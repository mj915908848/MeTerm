import { withControls } from './ui-fixture.mts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as model from '../src/batch-model.ts';
import * as identity from '../src/connection-identity.ts';
import * as danger from '../src/ai-danger-patterns.ts';

const ok = { status: 'completed', exitCode: 0, output: 'done' };
const yes = async () => true;
const run = (rows: model.BatchRow[], abort = new AbortController(), approve = yes) =>
  model.runBatch(rows, 'pwd', abort.signal, approve, () => {});
const row = (execute: model.BatchRow['execute']): model.BatchRow => ({ state: 'ready', ready: () => true, execute });

test('batch rejects control bytes, direction overrides and multiline input before approval', async () => {
  for (const cmd of ['', '  ', 'pwd\nls', 'pwd\r', '\t', 'a\x1b', 'x\u202e', 'x'.repeat(2049)]) {
    await model.runBatch([row(async () => assert.fail())], cmd, new AbortController().signal,
      async () => assert.fail(), () => {});
  }
  assert.equal(model.validBatchCommand('printf "中文"'), true);
});

test('only an idle, connected, hook-enabled normal prompt accepts input', () => {
  const mt: any = { transport: { connected: true }, terminal: { buffer: { active: { type: 'normal' } } },
    shellState: { hookInjected: true, phase: 'ready', promptOpen: true } };
  assert.ok(model.readyForBatch(mt));
  for (const change of [{ phase: 'agent_executing' }, { promptOpen: false }, { hookInjected: false }]) {
    assert.equal(model.readyForBatch({ ...mt, shellState: { ...mt.shellState, ...change } }), false);
  }
  assert.equal(model.readyForBatch({ ...mt, ended: true }), false);
  assert.equal(model.readyForBatch({ ...mt, transport: null }), false);
  mt.terminal.buffer.active.type = 'alternate';
  assert.equal(model.readyForBatch(mt), false);
});

test('declining does nothing and changing the target while waiting for the PTY lock prevents send', async () => {
  let live = true;
  let sends = 0;
  const r = row(async (_, check) => { live = false; check(); sends++; return ok; });
  r.ready = () => live;
  await run([r], undefined, async () => false);
  assert.equal(r.state, 'ready');
  await run([r]);
  assert.equal(r.state, 'blocked');
  assert.equal(sends, 0);
});

test('stop pending leaves the first four results intact and sends no further commands', async () => {
  const stop = new AbortController();
  let sends = 0;
  const rows = Array.from({ length: 12 }, () => row(async (_, check) => {
    check();
    sends++;
    await Promise.resolve();
    stop.abort();
    return ok;
  }));
  await run(rows, stop);
  assert.equal(sends, 4);
  assert.ok(rows.slice(0, 4).every(r => r.state === 'success'));
  assert.ok(rows.slice(4).every(r => r.state === 'blocked'));
});

test('retry never replays a success, an unknown exit, a timeout or an interactive prompt', async () => {
  const calls: number[] = [];
  const rows = [ok, { ...ok, exitCode: 1 }, { ...ok, exitCode: -1 },
    { ...ok, status: 'timeout' }, { ...ok, status: 'waiting_password' }].map((result, i) =>
    row(async (_, check) => { check(); calls.push(i); return result; }));
  await run(rows);
  assert.deepEqual(rows.map(r => r.state), ['success', 'failed', 'unknown', 'unknown', 'unknown']);
  calls.length = 0;
  await run(rows);
  assert.deepEqual(calls, [1]);
});

function batchDialog(extra: string[] = []) {
  const source = readFileSync(new URL('../src/batch-commands.ts', import.meta.url), 'utf8');
  const js = ts.transpile(withControls(source), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const nodes: any[] = [];
  const document = { body: { append() {} }, querySelector: () => null, createElement(tag: string) {
    const el = { tag, value: '', dataset: {}, append() {}, focus() {}, setAttribute() {}, addEventListener() {},
      open: false, showModal() { this.open = true; } };
    nodes.push(el);
    return el;
  } };
  const reviews: string[] = [];
  const sent: string[] = [];
  const configs = new Map();
  const terminals = new Map();
  const items = ['web', 'db', 'offline', 'alias', ...extra].map(name => {
    const raw = { name, host: name === 'alias' ? 'web' : name, username: 'ops', port: 22, authMethod: 'key' };
    configs.set(name, raw);
    terminals.set(name, { transport: { connected: true }, terminal: { buffer: { active: { type: 'normal' } } },
      shellState: { phase: 'ready', hookInjected: true, promptOpen: true, cwd: '/srv' } });
    return { name, raw, type: 'ssh', detail: 'ops@' + raw.host, sessions: name === 'offline' ? [] : [{ id: name, label: name }] };
  });
  const deps: Record<string, any> = {
    './batch-model': model, './connection-identity': identity, './ai-danger-patterns': danger,
    './app-state': { supportsConnectionWorkflow: true, sshConfigMap: configs, settings: {} },
    './terminal': { TerminalRegistry: { get: (id: string) => terminals.get(id) } },
    './tabs': { TabManager: { locateSession: () => ({}) } },
    './terminal-shell-type': { getShellType: () => 'bash' }, './ai-diagnosis': { redactEvidence: String },
    '@tauri-apps/plugin-dialog': { confirm: async (msg: string) => { reviews.push(msg); return true; } },
    './ai-tools-shell': { executeAgentCommand: async (id: string, cmd: string, _shell: string, _timeout: number,
      _signal: AbortSignal, check: () => void) => {
      check();
      sent.push(id + ':' + cmd);
      if (id === 'timeout') return { ...ok, status: 'timeout' };
      return { ...ok, exitCode: id === 'web' ? 0 : 1 };
    } },
  };
  const api: any = {};
  new Function('exports', 'require', 'document', js)(api, (id: string) => deps[id], document);
  api.openBatchCommands(items);
  const input = nodes.find(n => n.tag === 'textarea');
  input.value = 'pwd';
  input.oninput();
  const submit = nodes.find(n => n.textContent === 'Review and run');
  const retryFailed = nodes.find(n => n.textContent === 'Retry failed hosts');
  return { submit, retryFailed, nodes, input, reviews, sent, terminals, dialogs: deps['@tauri-apps/plugin-dialog'] };
}

test('review lists only live targets, deduplicates aliases, and reconfirms a single failed host', async () => {
  const { submit, retryFailed, nodes, input, reviews, sent } = batchDialog();
  submit.onclick();
  await new Promise(r => setImmediate(r));
  assert.deepEqual(sent, ['web:pwd', 'db:pwd']);
  assert.match(reviews[0], /ops@web.*\/srv/);
  assert.doesNotMatch(reviews[0], /offline|alias/);
  assert.ok(input.readOnly);
  assert.ok(retryFailed.hidden);
  nodes.find(n => n.textContent === 'Retry' && !n.hidden).onclick();
  await new Promise(r => setImmediate(r));
  assert.deepEqual(sent, ['web:pwd', 'db:pwd', 'db:pwd']);
  assert.match(reviews[1], /ops@db/);
  assert.doesNotMatch(reviews[1], /ops@web/);
});

test('group retry confirms only current failures and never replays uncertain outcomes', async () => {
  const { submit, retryFailed, reviews, sent, terminals, dialogs } = batchDialog(['cache', 'changed', 'timeout']);
  submit.onclick();
  await new Promise(r => setImmediate(r));
  assert.equal(retryFailed.hidden, false);
  terminals.get('changed').shellState.cwd = '/tmp';
  sent.length = 0;
  const confirm = dialogs.confirm;
  dialogs.confirm = async () => false;
  retryFailed.onclick();
  await new Promise(r => setImmediate(r));
  assert.deepEqual(sent, []);
  dialogs.confirm = confirm;
  retryFailed.onclick();
  retryFailed.onclick();
  await new Promise(r => setImmediate(r));
  assert.equal(reviews.length, 2);
  assert.match(reviews[1], /ops@db/);
  assert.match(reviews[1], /partial changes/);
  assert.match(reviews[1], /ops@cache/);
  assert.doesNotMatch(reviews[1], /web|offline|alias|timeout|changed/);
  assert.deepEqual(sent, ['db:pwd', 'cache:pwd']);
  terminals.get('db').transport.connected = false;
  terminals.get('cache').shellState.promptOpen = false;
  retryFailed.onclick();
  await new Promise(r => setImmediate(r));
  assert.equal(reviews.length, 2);
  assert.equal(sent.length, 2);
});
