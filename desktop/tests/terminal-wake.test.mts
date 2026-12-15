import assert from 'node:assert/strict';
import test from 'node:test';
import { watchTerminalWake } from '../src/terminal-wake.ts';

function setup(t, enabled = true) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const calls: boolean[] = [];
  const stop = watchTerminalWake(page, enabled, long => calls.push(long));
  const change = (state: string) => {
    page.visibilityState = state;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  return {
    calls, change, stop,
    tick(elapsed: number) { now += elapsed; t.mock.timers.tick(10_000); },
  };
}

test('visible webview detects one suspension even without visibilitychange', t => {
  const w = setup(t);
  w.tick(10_000);
  w.tick(40_000);
  assert.deepEqual(w.calls, []);
  w.tick(65_000);
  w.change('visible');
  w.tick(10_000);
  assert.deepEqual(w.calls, [true]);
  w.stop();
  w.tick(90_000);
  assert.deepEqual(w.calls, [true]);
});

test('hidden windows defer recovery until visible and preserve short lock rendering', t => {
  const w = setup(t);
  w.change('hidden');
  w.tick(90_000);
  assert.deepEqual(w.calls, []);
  w.change('visible');
  w.tick(10_000);
  w.change('hidden');
  w.tick(12_000);
  w.change('visible');
  assert.deepEqual(w.calls, [true, false]);
  w.stop();
});

test('unsupported platforms keep visibility-only recovery', t => {
  const w = setup(t, false);
  w.tick(100_000);
  assert.deepEqual(w.calls, []);
  w.change('hidden');
  w.tick(31_000);
  w.change('visible');
  assert.deepEqual(w.calls, [true]);
  w.stop();
});
