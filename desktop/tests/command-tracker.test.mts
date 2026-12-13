import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CommandTracker, matchesStatus, resultLabel } from '../src/command-tracker.ts';

test('uses the hook clock and the directory before cd', () => {
  const tracker = new CommandTracker();
  tracker.submit('/home', 123);
  assert.equal(tracker.running, true);
  assert.deepEqual(tracker.prompt('cd src', 0, 13, 999), {
    command: 'cd src', exitCode: 0, durationMs: 13, cwd: '/home',
  });
  assert.equal(tracker.running, false);
  assert.equal(resultLabel(tracker.latest!), '✓ · 13 ms');
});

test('interactive Enter does not restart the timer, sessions remain independent', () => {
  const a = new CommandTracker();
  const b = new CommandTracker();
  a.submit('/one', 0);
  b.submit('/two', 100);
  a.submit('/other', 150);
  assert.equal(resultLabel(a.prompt('build', 2, 0, 31000)!), '✗ 2 · 31.0 s');
  assert.equal(a.latest?.cwd, '/one');
  assert.equal(b.running, true);
  assert.equal(b.prompt('test', 1, null, 300)?.durationMs, 200);
});

test('private and empty prompts clear pending timing and previous actions', () => {
  const tracker = new CommandTracker();
  for (const cmd of ['', '   ', ' secret']) {
    tracker.prompt('old', 0, 200);
    tracker.submit('/a', 0);
    assert.equal(tracker.prompt(cmd, 1, 5000), undefined);
    assert.equal(tracker.latest, undefined);
    assert.equal(tracker.running, false);
  }
  assert.equal(tracker.prompt('pwd', 0)?.durationMs, undefined);
  assert.equal(resultLabel(tracker.latest!), '✓');
});

test('missing start can still use positive hook duration, invalid times are ignored', () => {
  const tracker = new CommandTracker();
  assert.equal(tracker.prompt('test', 1, 530)?.durationMs, 530);
  for (const value of [null, undefined, 0, -1, Infinity]) {
    assert.equal(tracker.prompt('test', 1, value)?.durationMs, undefined);
  }
});

test('old and hookless history never count as successes or failures', () => {
  const exits = [0, 1, undefined, 127];
  assert.deepEqual(exits.filter(code => matchesStatus(code, 'success')), [0]);
  assert.deepEqual(exits.filter(code => matchesStatus(code, 'failure')), [1, 127]);
  assert.deepEqual(exits.filter(code => matchesStatus(code, '')), exits);
  assert.equal(resultLabel({}), '');
});

test('enable command tracking only in Windows and macOS desktop webviews', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true, value: { documentElement: { classList: { toggle() {} } } },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  for (const [platform, expected] of [
    ['Windows NT 10.0; Win64; x64', true],
    ['Macintosh; Intel Mac OS X 10_15_7', true],
    ['X11; Linux x86_64', false],
  ] as const) {
    const mock = t.mock.getter(navigator, 'userAgent', () => 'Mozilla/5.0 (' + platform + ')');
    const state = await import('../src/app-state.ts?ua=' + encodeURIComponent(platform));
    assert.equal(state.supportsCommandTracking, expected, platform);
    mock.mock.restore();
  }
});
