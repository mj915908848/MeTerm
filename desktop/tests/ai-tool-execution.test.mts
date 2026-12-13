import assert from 'node:assert/strict';
import test from 'node:test';
import { executeTool } from '../src/ai-tool-execution.ts';
import { runTools } from '../src/ai-tool-orchestrator.ts';

const handler = (execute: Function, safe = false, name = 'write_file'): any =>
  ({ definition: { name, parameters: { properties: {}, required: [] } }, execute, isConcurrencySafe: safe });

test('serial timeout aborts the child and pairs all skipped calls without retrying', async () => {
  const calls = ['1', '2', '3'].map(id => ({ id, type: 'function', function: { name: 'write_file', arguments: '{}' } }));
  const late = Promise.withResolvers<string>();
  let fired = 0;
  let stopped = false;
  const tool = handler((_: unknown, ctx: any) => {
    ctx.abortSignal.addEventListener('abort', () => fired++);
    return late.promise;
  });
  const results = await runTools(calls as any, () => tool, async () => {
    const out = await executeTool(tool, {}, {} as any, 5);
    stopped = !!out.uncertain;
    return out;
  }, () => stopped, () => 'unknown prior outcome');
  late.reject(new Error('late rejection'));
  assert.equal(fired, 1);
  assert.deepEqual(results.map(r => r.callId), ['1', '2', '3']);
  assert.match(String(results[0].result), /Outcome unknown/);
  assert.equal(results[1].result, 'unknown prior outcome');
  assert.ok(results.every(r => r.isError));
});

test('parallel reads have independent deadlines and leave the parent active', async () => {
  const parent = new AbortController();
  const ctx = { abortSignal: parent.signal } as any;
  const pending = Promise.withResolvers<string>();
  const tool = handler(() => pending.promise, true, 'read_file');
  const other = executeTool(tool, {}, ctx, 1000);
  const first = await executeTool(tool, {}, ctx, 5);
  assert.equal(first.uncertain, false);
  assert.equal(parent.signal.aborted, false);
  pending.resolve('ok');
  assert.equal((await other).result, 'ok');
});

test('abort propagates and blocks later dispatch, including self-managed tools', async () => {
  let count = 0;
  const parent = new AbortController();
  const ctx = { abortSignal: parent.signal } as any;
  const work = () => { count++; return new Promise(() => {}); };
  const result = executeTool(handler(work), {}, ctx);
  parent.abort();
  assert.equal((await result).uncertain, true);
  assert.equal((await executeTool(handler(work, false, 'run_command'), {}, ctx)).isError, true);
  assert.equal(count, 1);
});

test('self-managed tools keep their own deadline and errors are normalized', async () => {
  const slow = handler(async () => new Promise(resolve => setTimeout(() => resolve('done'), 15)), false, 'run_command');
  assert.equal((await executeTool(slow, {}, {} as any, 1)).result, 'done');
  const failed = await executeTool(handler(async () => { throw 'IPC failed'; }), {}, {} as any);
  assert.deepEqual(failed, { status: 'failed', result: 'IPC failed', isError: true });
});
