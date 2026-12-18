import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const js = ts.transpile(readFileSync(new URL('../src/window-utils.ts', import.meta.url), 'utf8'),
  { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });

function fixture(error?: Error) {
  const api = {} as { revealAfterPaint(label: string): Promise<void> };
  const calls: unknown[] = [];
  async function invoke(...args: unknown[]) {
    calls.push(args);
    if (error) throw error;
  }
  let id = 0;
  const frames = new Map<number, () => void>();
  const timers = new Map<number, () => void>();
  function tick(queue: typeof frames) {
    assert.equal(queue.size, 1);
    const [key, callback] = [...queue][0];
    queue.delete(key);
    callback();
  }
  new Function('exports', 'require', 'navigator', 'requestAnimationFrame', 'cancelAnimationFrame',
    'setTimeout', 'clearTimeout', js)(
    api, () => ({ invoke }), { userAgent: 'Macintosh' },
    (fn: () => void) => { frames.set(++id, fn); return id; },
    (key: number) => frames.delete(key),
    (fn: () => void, ms: number) => { assert.equal(ms, 500); timers.set(++id, fn); return id; },
    (key: number) => timers.delete(key),
  );
  return { calls, frames, timers, tick, done: api.revealAfterPaint('main') };
}

test('window reveal waits for a paint opportunity and cancels its deadline', async () => {
  const { calls, frames, timers, tick, done } = fixture();
  tick(frames);
  await Promise.resolve();
  assert.deepEqual(calls, []);
  tick(frames);
  await done;
  assert.equal(timers.size, 0);
  assert.deepEqual(calls, [['reveal_window', { label: 'main' }]]);
});

for (const elapsed of [0, 1]) {
  test(`window reveal handles suspended rendering after ${elapsed} frames`, async () => {
    const { calls, frames, timers, tick, done } = fixture();
    if (elapsed) tick(frames);
    tick(timers);
    await done;
    assert.equal(frames.size, 0);
    assert.equal(calls.length, 1);
  });
}

test('window reveal reports a native error to the caller', async () => {
  const { timers, tick, done } = fixture(new Error('window unavailable'));
  tick(timers);
  await assert.rejects(done, /window unavailable/);
});
