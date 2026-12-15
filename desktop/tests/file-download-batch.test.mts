import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { drawerDownloads, planDownloads } from '../src/file-download-batch.ts';

const file = (path: string, size = 1, isDir = false) => ({ path, size, isDir });

test('same-name files retain remote paths and receive unique local names', () => {
  const items = ['/a/log.txt', '/b/LOG.txt', '/c/log (2).txt', '/a/.env', '/b/.env',
    '/a/é', '/b/e\u0301'].map(path => file(path));
  const { files } = planDownloads(items, false);
  assert.deepEqual(files.map(f => f.remotePath), items.map(f => f.path));
  assert.deepEqual(files.map(f => f.filename),
    ['log.txt', 'LOG (2).txt', 'log (2) (2).txt', '.env', '.env (2)', 'é', 'e\u0301 (2)']);
});

test('folders and unsafe local path components are excluded', () => {
  const items = ['/a/..', '/a/.', '/a/..\\other', '/a/nul.txt', '/a/LPT1', '/a/x:y', '/a/x.', '/a/ok']
    .map(path => file(path));
  items.push(file('/a/folder', 0, true));
  assert.deepEqual(planDownloads(items, true).files.map(f => f.filename), ['ok']);
  assert.equal(planDownloads(items, true).skipped, 8);
});

const js = ts.transpile(readFileSync(new URL('../src/file-transfer-control.ts', import.meta.url), 'utf8'), {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
});

function harness(parent: string | null = '/Downloads', collision = false) {
  const calls: any[] = [], history: any[] = [], folders: string[] = [], dialogs: any[] = [], notices: any[] = [];
  const deps = {
    planDownloads, Channel: class {}, createDownloadState: () => ({}),
    getLanguage: () => 'en', showToast: o => notices.push(o),
    open: async options => { dialogs.push(options); return parent; },
    join: async (p, f) => p + '/' + f, sep: () => '/',
    mkdir: async (dir, options) => {
      assert.equal(options.recursive, false);
      if (collision) throw new Error('folder already exists');
      folders.push(dir);
    },
    invoke: async (cmd, options) => { calls.push({ cmd, ...options }); },
  };
  const api: any = {};
  new Function('exports', 'require', js)(api, () => deps);
  const ctx = {
    sessionId: 's', isConnected: true, useBackendDownload: true,
    activeDownloads: new Map(), downloadQueue: [] as any[],
    addTransferRecords: rows => rows.map(row => String(history.push({ ...row, status: 'pending' }))),
    findRecord: id => history[Number(id) - 1],
    updateTransferProgress: (id, _progress, status) => { history[Number(id) - 1].status = status; },
  };
  return { api, ctx, calls, history, folders, dialogs, notices };
}

test('one directory picker, three concurrent slots, individual failure and queued cancellation', async () => {
  const h = harness();
  const items = Array.from({ length: 5 }, (_, i) => file('/' + i + '/abc.txt', i));
  await h.api.downloadSelection(h.ctx, [...items, file('/dir', 0, true)]);
  assert.equal(h.dialogs.length, 1);
  assert.equal(h.dialogs[0].directory, true);
  assert.equal(h.folders.length, 1);
  assert.equal(h.history.length, 5);
  assert.equal(h.calls.length, 3);
  assert.equal(h.ctx.downloadQueue.length, 2);
  assert.equal(h.calls[1].savePath, h.folders[0] + '/abc (2).txt');
  assert.equal(h.calls[1].remotePath, '/1/abc.txt');
  assert.equal(h.history[1].size, 1);
  await h.api.cancelTransfer(h.ctx, '5');
  h.calls[0].onEvent.onmessage({ kind: 'failed', message: 'read error' });
  assert.equal(h.calls.length, 4);
  assert.equal(h.ctx.downloadQueue.length, 0);
  assert.equal(h.history[0].status, 'failed');
  assert.equal(h.history[4].status, 'cancelled');
  assert.equal(h.calls[3].remotePath, '/3/abc.txt');
});

test('picker cancellation, disconnect and folder collision never queue a download', async () => {
  const disconnected = harness();
  for (const h of [harness(null), harness('/Downloads', true), disconnected]) {
    const task = h.api.downloadSelection(h.ctx, [file('/a'), file('/b')]);
    if (h === disconnected) h.ctx.isConnected = false;
    await task;
    assert.equal(h.calls.length, 0);
    assert.equal(h.history.length, 0);
    assert.equal(h.folders.length, 0);
  }
});

test('drawer selection snapshots the active directory and ignores missing rows', () => {
  const rows = [{ name: 'a', size: 8, is_dir: false }, { name: 'dir', size: 0, is_dir: true }];
  assert.deepEqual(drawerDownloads('/', ['a', 'missing', 'dir'], rows), [file('/a', 8), file('/dir', 0, true)]);
  assert.deepEqual(drawerDownloads('/srv', ['a'], rows), [file('/srv/a', 8)]);
});
