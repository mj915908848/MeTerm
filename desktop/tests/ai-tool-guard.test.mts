import test from 'node:test';
import assert from 'node:assert/strict';
import { ToolRunGuard } from '../src/ai-tool-guard.ts';
import { executeTool } from '../src/ai-tool-execution.ts';
import { modelToolText, toolOutcome } from '../src/ai-tool-outcome.ts';
import { newSelfCheckState, noteToolCall, resultLooksFailed } from '../src/ai-self-check.ts';

function fixture() {
  const guard = new ToolRunGuard();
  const calls: string[] = [];
  const handler = (name: string, result = 'ok'): any => ({
    definition: { name, parameters: {
      properties: { pane: { type: 'number' }, path: { type: 'string' }, content: { type: 'string' }, sudo: { type: 'boolean' } },
      required: name === 'write_file' ? ['path', 'content'] : [],
    } },
    requiresConfirm: () => name === 'write_file',
    isConcurrencySafe: name.startsWith('read'),
    execute: async () => { calls.push(name); return result; },
  });
  const run = (name: string, args: any, round: number, session = 'a', result?: string) =>
    guard.execute(handler(name, result), args, {} as any, session, round);
  return { calls, handler, run };
}

test('invalid final arguments cannot dispatch or leak their values', async () => {
  const { handler, calls } = fixture();
  const args = { path: 'a', content: '' };
  for (const invalid of [{ path: 'a' }, ...[{ content: null }, { sudo: 'secret' }, { secret: true },
    { pane: 0 }, { pane: NaN }, { pane: 1.5 }, { path: ' ' }, { path: 'a\0' }].map(patch => ({ ...args, ...patch }))]) {
    const out = await executeTool(handler('write_file'), invalid, {} as any);
    assert.equal(out.status, 'failed');
    assert.doesNotMatch(String(out.result), /secret/);
  }
  assert.deepEqual(calls, []);
});

test('a retry needs a matching read from a later, already observed round', async () => {
  const { run, calls } = fixture();
  const write = (round: number) => run('write_file', { content: '', path: 'x' }, round);
  await run('write_file', { path: 'x', content: '' }, 1);
  await run('read_file', { path: 'x' }, 1);
  await run('read_file', { path: 'x' }, 2, 'b');
  await run('read_file', { path: 'y' }, 2);
  await run('read_output', {}, 2);
  assert.equal((await write(3)).isError, true);
  await run('read_file', { path: 'x' }, 3);
  assert.equal((await write(3)).isError, true);
  assert.equal((await write(4)).status, 'success');
  assert.equal(calls.filter(n => n === 'write_file').length, 2);
});

test('only concurrent equivalent reads share dispatch, failures stop after two attempts', async () => {
  const { run, calls } = fixture();
  const read = (session = 'a') => run('read_file', { path: 'x' }, 1, session);
  await Promise.all([read(), read(), read('b')]);
  assert.equal(calls.length, 2);
  await read();
  assert.equal(calls.length, 3);
  for (let round = 2; round <= 4; round++) await run('read_file', { path: 'x' }, round, 'a', 'Error: unavailable');
  assert.equal(calls.length, 5);
});

test('only a confirmed exit zero verifies a change, terminal headers stay intact', () => {
  const state = newSelfCheckState();
  noteToolCall(state, 'write_file', true, false);
  for (const [header, expected] of [['completed, exit: 2', 'failed'], ['completed, exit: -1', 'unknown'],
    ['timeout', 'timeout'], ['waiting_password', 'waiting'], ['completed, exit: 130', 'cancelled'],
    ['completed, elapsed: 2s, exit: 0', 'success']]) {
    const result = '[pane: 2]\n[status: ' + header + ']\noutput';
    assert.equal(toolOutcome('run_command', result).status, expected);
    noteToolCall(state, 'run_command', false, resultLooksFailed(result, 'run_command'));
    assert.equal(state.unverifiedChange, expected !== 'success');
    assert.equal(modelToolText(result, true), result);
  }
  assert.equal(toolOutcome('read_file', '[status: completed, exit: 1]').status, 'success');
  assert.equal(toolOutcome('read_file', 'Error handling guide').status, 'success');
  assert.equal(toolOutcome('read_screen', { text: '[read_screen: failed to capture terminal]' }).status, 'failed');
  assert.equal(modelToolText('Error: missing', true), 'Error: missing');
});

test('unrelated reads and the same relative path in another directory do not unlock a write', async () => {
  const guard = new ToolRunGuard();
  const { handler, calls } = fixture();
  const write = (round: number) => guard.execute(handler('write_file'), { path: 'app.conf', content: 'x' },
    { cwd: '/first' } as any, 'a', round);
  const read = (cwd: string, path: string) => guard.execute(handler('read_file'), { path }, { cwd } as any, 'a', 2);
  await write(1);
  await read('/second', 'app.conf');
  await Promise.all(Array.from({ length: 20 }, (_, i) => read('/first', 'other-' + i)));
  assert.equal((await write(3)).isError, true);
  await guard.execute(handler('read_file'), { path: 'app.conf' }, { cwd: '/first' } as any, 'a', 4);
  assert.equal((await write(5)).status, 'success');
  assert.equal(calls.filter(name => name === 'write_file').length, 2);
});
