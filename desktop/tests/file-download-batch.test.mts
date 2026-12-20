import { withControls } from './ui-fixture.mts';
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

const js = ts.transpile(withControls(readFileSync(new URL('../src/file-transfer-control.ts', import.meta.url), 'utf8')), {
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

test('holding a session prevents queued starts even after a running download fails', async () => {
  const h = harness();
  const tracked = new Set();
  const policy = { slots: 1, track: record => tracked.add(record) };
  Object.assign(h.ctx, { queuePolicy: policy });
  await h.api.downloadSelection(h.ctx, [file('/a'), file('/b'), file('/c'), file('/d')]);
  assert.equal(tracked.size, 4);
  assert.equal(h.calls.length, 1);
  policy.slots = 0;
  h.calls[0].onEvent.onmessage({ kind: 'failed', message: 'read error' });
  assert.equal(h.calls.length, 1);
  assert.equal(h.ctx.downloadQueue.length, 3);
  await h.api.cancelTransfer(h.ctx, '3');
  policy.slots = 2;
  await h.api.processNextDownload(h.ctx);
  assert.deepEqual(h.calls.map(c => c.remotePath), ['/a', '/b', '/d']);
});

test('upload queue observes the same live limit and leaves running files alone', async () => {
  const h = harness();
  const policy = { slots: 0 };
  const uploads = [1,2,3].map(i => ({
    localFilePath: '/local/' + i, path: '/remote/' + i, filename: String(i),
    numTransferId: i, transferId: String(i), size: 1,
  }));
  h.history.push(...uploads.map(() => ({status:'pending'})));
  const activeUploads = new Map();
  Object.assign(h.ctx, {queuePolicy: policy, activeUploads, uploadQueue: uploads, useBackendUpload: true});
  await h.api.processNextUpload(h.ctx);
  assert.equal(h.calls.length, 0);
  policy.slots = 2;
  await h.api.processNextUpload(h.ctx);
  assert.equal(activeUploads.size, 2);
  policy.slots = 1;
  await h.api.processNextUpload(h.ctx);
  assert.equal(activeUploads.size, 2);
  assert.equal(uploads.length, 1);
});

test('both views share controls and retry only live failed files from this session', async () => {
  const source = readFileSync(new URL('../src/file-queue-panel.ts', import.meta.url), 'utf8');
  const compiled = ts.transpile(withControls(source), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  class Element {
    children: any[] = [];
    add() {} setAttribute() {}
    append(...nodes: unknown[]) { this.children.push(...nodes); }
    prepend(bar: Element) { this.children = bar.children; }
  }
  const api: any = {};
  let timer: (() => void) | undefined;
  let beats = 0;
  const win = {setInterval(fn) { timer = fn; return 1; }, clearInterval() { timer = undefined; }};
  new Function('exports','require','document','Option','requestAnimationFrame','window', compiled)(
    api, () => ({getLanguage: () => 'en'}), {createElement: () => new Element()}, Element, fn => fn(), win);
  const rows = ['failed','cancelled','completed','failed'].map((status,i) =>
    ({type:'download', path:'/dir/'+i, status, size:1}));
  const retries: any[] = [];
  let drains = 0;
  const queue = new api.SessionQueue({
    heartbeat: () => beats++,
    records: () => rows,
    counts: () => ({ uploads: 0, downloads: 1, waiting: 4 }),
    drain: () => drains++,
    retry: async files => { retries.push(files); return retries.length > 1; },
  });
  rows.slice(0,3).forEach(r => queue.track(r));
  const drawer = new Element(), sidebar = new Element();
  queue.mount(drawer, 'drawer');
  queue.mount(sidebar, 'sidebar');
  drawer.children[2].onclick();
  assert.equal(queue.slots, 0);
  timer!();
  assert.equal(beats, 1);
  sidebar.children[1].value = '2';
  sidebar.children[1].onchange();
  assert.equal(drains, 0);
  sidebar.children[2].onclick();
  assert.equal(queue.slots, 2);
  assert.equal(timer, undefined);
  assert.equal(drains, 1);
  assert.equal(drawer.children[1].value, '2');
  const retry = drawer.children[3];
  retry.onclick();
  sidebar.children[3].onclick();
  await Promise.resolve();
  assert.deepEqual(retries, [[file('/dir/0')]]);
  assert.equal(retry.hidden, false);
  retry.onclick();
  await Promise.resolve();
  assert.equal(retry.hidden, true);
  assert.equal(sidebar.children[3].hidden, true);
});

test('cancelling a pending row in another session does not change shared history', async () => {
  const h = harness();
  h.history.push({type:'download',status:'pending'});
  assert.equal(await h.api.cancelTransfer(h.ctx, '1'), false);
  assert.equal(h.history[0].status, 'pending');
});

test('mixed selections and folder-only selections go through one backend task', async () => {
  for (const files of [[file('/logs',0,true)], [file('/logs',0,true),file('/q "x".txt')]]) {
    const h = harness();
    Object.assign(h.ctx, {queuePolicy: {slots: 1, track: () => assert.fail('not a plain file')}});
    assert.ok(await h.api.downloadSelection(h.ctx, files));
    assert.equal(h.dialogs.length, 1);
    assert.equal(h.calls.length, 1);
    assert.equal(h.folders.length, 0);
    assert.deepEqual(h.calls[0].bundle, {paths:files.map(f=>f.path), archive:false});
    h.calls[0].onEvent.onmessage({kind:'progress',written:500,total_size:0});
    assert.equal(h.history[0].bundleBytes,500);
  }
});

test('archive option snapshots paths, respects hold and does not start after picker cancellation', async () => {
  for (const parent of [null, '/Downloads']) {
    const h=harness(parent);
    const policy={slots:0};
    Object.assign(h.ctx,{queuePolicy:policy});
    const files=[file('/a'),file('/b')];
    const task=h.api.downloadSelection(h.ctx,files,true);
    files[0].path='/changed';
    assert.equal(await task,!!parent);
    assert.equal(h.calls.length,0);
    policy.slots=1;
    await h.api.processNextDownload(h.ctx);
    if (!parent) assert.equal(h.calls.length,0);
    else {
      assert.match(h.calls[0].savePath,/\.tar\.gz$/);
      assert.deepEqual(h.calls[0].bundle,{paths:['/a','/b'],archive:true});
    }
  }
});
