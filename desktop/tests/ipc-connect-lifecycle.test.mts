import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/terminal-websocket.ts', import.meta.url), 'utf8');
const file = ts.createSourceFile('terminal-websocket.ts', source, ts.ScriptTarget.Latest, true);
const connectIpcNode = file.statements.find((node): node is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(node) && node.name?.text === 'connectIpc');
assert.ok(connectIpcNode?.body);

function harness(errors: string[] = []) {
  const retries: { run: () => void, delay: number }[] = [];
  const owners: (string | null)[] = [];
  let finishConnect!: () => void;
  const pending = new Promise<void>((resolve) => { finishConnect = resolve; });
  const transports: Array<{ closed: boolean; clientId: string; onmessage: unknown; onclose: unknown; connect: () => Promise<void>; close: () => void }> = [];
  const statuses: string[] = [];
  const events: string[] = [];
  class FakeTransport {
    clientId = 'ipc-owner';
    closed = false;
    onmessage: unknown = null;
    onclose: unknown = null;
    constructor(_sessionId: string, owner: string | null) { transports.push(this); owners.push(owner); }
    async connect() { await pending; if (errors.length) throw new Error(errors.shift()); }
    close() { this.closed = true; }
  }
  const js = ts.transpile(`${source.slice(connectIpcNode.getStart(file), source.indexOf('export function connectTerminal'))}; return connectIpc;`, {
    module: ts.ModuleKind.None,
    target: ts.ScriptTarget.ES2022,
  });
  const document = { dispatchEvent: (event: { type: string }) => events.push(event.type) };
  class CustomEvent {
    type: string;
    options: unknown;
    constructor(type: string, options: unknown) { this.type = type; this.options = options; }
  }
  const connectIpc = new Function('IpcTransport', 'document', 'CustomEvent', 'handleIncomingMessage', 'setTimeout', 'console', js)(
    FakeTransport,
    document,
    CustomEvent,
    () => events.push('output'),
    (run, delay) => retries.push({ run, delay }),
    { error() {} },
  ) as (mt: Record<string, unknown>, callbacks: Record<string, unknown>, recovering?: boolean) => Promise<void>;
  const mt: Record<string, unknown> = {
    id: 'session-1', ended: false, transport: null, clientId: null,
    reconnectAttempt: 0, onStatus: (status: string) => statuses.push(status),
  };
  const callbacks = {
    onTransportReady() {}, onDisconnect() {},
    scheduleSettleResize() {}, getSettings: () => null,
    sendEncoding() {}, onReconnectNeeded() {},
  };
  return { connectIpc, mt, callbacks, transports, statuses, events, finishConnect, retries, owners };
}

test('late IPC connect after teardown closes its native client without reviving terminal', async () => {
  const h = harness();
  const connecting = h.connectIpc(h.mt, h.callbacks);
  h.mt.ended = true; // detach/destroy marks ended while mt.transport is still null
  h.finishConnect();
  await connecting;

  assert.equal(h.transports[0].closed, true);
  assert.equal(h.mt.transport, null);
  assert.equal(h.mt.clientId, null);
  assert.deepEqual(h.statuses, ['connecting']);
  assert.deepEqual(h.events, []);
});

test('overlapping wake and stale-channel recovery attach only one native client', async () => {
  const h = harness();
  const first = h.connectIpc(h.mt, h.callbacks, true);
  await h.connectIpc(h.mt, h.callbacks, true);
  assert.equal(h.transports.length, 1);
  h.finishConnect();
  await first;
  assert.deepEqual(h.statuses, ['connecting', 'connected']);
  assert.equal(h.mt.ipcConnecting, false);
});

test('wake retries with the original owner until the backend reports it expired', async () => {
  const h = harness(['temporarily unavailable', 'client not found']);
  h.mt.clientId = 'original';
  h.finishConnect();
  await h.connectIpc(h.mt, h.callbacks, true);
  for (const delay of [250, 500]) {
    const retry = h.retries.shift()!;
    assert.equal(retry.delay, delay);
    retry.run();
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.deepEqual(h.owners, ['original', 'original', null]);
  assert.equal(h.mt.reconnectAttempt, 0);
  assert.deepEqual(h.events, ['meterm-terminal-connected']);
  assert.equal(h.transports[0].onmessage, null);
});

test('missing session, first launch failure and closed panes do not retry', async () => {
  for (const [reason, wake] of [['session not found', true], ['unavailable', false]] as const) {
    const h = harness([reason]);
    h.finishConnect();
    await h.connectIpc(h.mt, h.callbacks, wake);
    assert.equal(h.retries.length, 0);
    assert.equal(h.statuses.at(-1), 'disconnected');
  }
  const h = harness(['unavailable']);
  h.finishConnect();
  await h.connectIpc(h.mt, h.callbacks, true);
  h.mt.ended = true;
  h.retries.shift()!.run();
  assert.equal(h.transports.length, 1);
});

test('persistent wake failures stop after five retries', async () => {
  const h = harness(Array(6).fill('unavailable'));
  h.finishConnect();
  await h.connectIpc(h.mt, h.callbacks, true);
  for (const delay of [250, 500, 1000, 2000, 4000]) {
    const retry = h.retries.shift()!;
    assert.equal(retry.delay, delay);
    retry.run();
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(h.retries.length, 0);
  assert.equal(h.statuses.at(-1), 'disconnected');
});

test('a lost live transport checks the old session once before offering manual login', async () => {
  const errors: string[] = [];
  const h = harness(errors);
  h.finishConnect();
  await h.connectIpc(h.mt, h.callbacks);
  errors.push('session not found');
  const old = h.transports[0];
  assert.equal(typeof old.onclose, 'function');
  (old.onclose as () => void)();
  (old.onclose as () => void)();
  assert.equal(h.mt.transport, null);
  assert.equal(h.retries.length, 1);
  const retry = h.retries.shift()!;
  assert.equal(retry.delay, 250);
  retry.run();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.owners, [null, 'ipc-owner']);
  assert.deepEqual(h.statuses, ['connecting', 'connected', 'reconnecting', 'connecting', 'disconnected']);
  assert.equal(h.retries.length, 0);
  assert.deepEqual(h.events, ['meterm-terminal-connected']);
});

test('accept early IPC output but ignore queued messages from a replaced channel', async () => {
  const h = harness();
  const first = h.connectIpc(h.mt, h.callbacks);
  const message = h.transports[0].onmessage as () => void;
  message();
  h.finishConnect();
  await first;
  await h.connectIpc(h.mt, h.callbacks);
  assert.equal(h.transports.length, 1);
  h.mt.transport = null;
  await h.connectIpc(h.mt, h.callbacks);
  message();
  (h.transports[0].onclose as () => void)();
  assert.equal(h.mt.transport, h.transports[1]);
  assert.deepEqual(h.events, ['output', 'meterm-terminal-connected', 'meterm-terminal-connected']);
  assert.equal(h.retries.length, 0);
});

test('a status callback closing the tab suppresses subsequent connection events', async () => {
  const h = harness();
  h.mt.onStatus = (status: string) => { if (status === 'connected') h.mt.ended = true; };
  h.finishConnect();
  await h.connectIpc(h.mt, h.callbacks);
  assert.deepEqual(h.events, []);
});

test('a cancelled retry callback cannot replace a newer scheduled retry', async () => {
  const h = harness(['temporarily unavailable']);
  h.finishConnect();
  await h.connectIpc(h.mt, h.callbacks, true);
  h.mt.reconnectTimer = 42;
  h.retries[0].run();
  assert.equal(h.mt.reconnectTimer, 42);
  assert.equal(h.transports.length, 1);
});
