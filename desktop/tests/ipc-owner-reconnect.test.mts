import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as protocol from '../src/protocol.ts';

const source = readFileSync(new URL('../src/terminal-transport.ts', import.meta.url), 'utf8');
function makeTransport(invokeInput?: () => Promise<void>) {
  const calls: Array<{ command: string; args: Record<string, unknown> }> = [];
  class Channel<T> { onmessage: ((payload: T) => void) | null = null; }
  const invoke = async (command: string, args: Record<string, unknown>) => {
    calls.push({ command, args });
    if (command === 'ipc_connect_session') return JSON.stringify({ client_id: 'owner-id', conn_gen: 2, role: 'viewer', cols: 80, rows: 24 });
    if (command === 'ipc_session_input') return invokeInput?.();
    return undefined;
  };
  const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const api = {};
  new Function('exports', 'require', js)(api, key => {
    if (key === '@tauri-apps/api/core') return { invoke, Channel };
    if (key === './protocol') return protocol;
    throw new Error(key);
  });
  const Type = (api as { IpcTransport: unknown }).IpcTransport as new (sessionId: string, clientId: string | null) => {
    connected: boolean;
    onclose: () => void;
    connect: () => Promise<unknown>;
    send: (data: Uint8Array) => void;
    outputConsumed: (size: number) => void;
    close: () => void;
  };
  return { Type, calls };
}

test('IPC reconnect carries the original owner ID and every action is generation-bound', async () => {
  const h = makeTransport();
  const transport = new h.Type('session-1', 'owner-id');
  await transport.connect();
  transport.send(new Uint8Array([protocol.MsgInput, 65]));
  await Promise.resolve();
  transport.close();
  assert.deepEqual(h.calls.map(c => c.command), [
    'ipc_connect_session', 'ipc_session_input', 'ipc_disconnect_session',
  ]);

  assert.equal(h.calls[0].args.clientId, 'owner-id');
  for (const call of h.calls.filter((call) => call.command !== 'ipc_connect_session')) {
    assert.equal(call.args.clientId, 'owner-id');
    assert.equal(call.args.connGen, 2, `${call.command} must not borrow a replacement connection`);
  }
});

for (const reason of ['session not found', 'ipc-client-stale']) {
  test(`IPC input reports a lost connection exactly once on ${reason}`, async () => {
    const h = makeTransport(async () => { throw reason; });
    const transport = new h.Type('session-1', 'owner-id');
    let closes = 0;
    transport.onclose = () => { closes++; };
    await transport.connect();
    transport.send(new Uint8Array([protocol.MsgInput, 65]));
    transport.send(new Uint8Array([protocol.MsgInput, 66]));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(transport.connected, false);
    assert.equal(closes, 1);
    assert.equal(h.calls.filter(c => c.command === 'ipc_session_input').length, 1);
  });
}

test('parser ACKs retain early replay, coalesce tiny frames and stop on close', async () => {
  const h = makeTransport();
  const transport = new h.Type('session-1', null);
  const ready = transport.connect();
  transport.outputConsumed(131072);
  const reports = () => h.calls.filter(c => c.command === 'ipc_session_output_ack');
  assert.equal(reports().length, 0);
  await ready;
  assert.deepEqual(reports()[0].args, {
    sessionId: 'session-1', clientId: 'owner-id', connGen: 2, total: 131072,
  });
  for (let i = 0; i < 127; i++) transport.outputConsumed(2);
  assert.equal(reports().length, 1);
  transport.outputConsumed(2);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reports()[1].args.total, 262144);
  transport.close();
  transport.outputConsumed(131072);
  assert.equal(reports().length, 2);
});

test('queued file controls never run with cleared ownership after close', async () => {
  const h = makeTransport();
  const transport = new h.Type('session-1', 'owner-id');
  await transport.connect();
  transport.send(new Uint8Array([protocol.MsgFileUploadStart, 1]));
  transport.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.some(c => c.command === 'ipc_session_control'), false);
});
