import assert from 'node:assert/strict';
import test from 'node:test';
import { watchTerminalPaint } from '../src/terminal-paint.ts';

function setup() {
  const calls: string[] = [];
  let write: () => void, render: () => void;
  const service = {
    _isPaused: false,
    _handleIntersectionChange(entry: { isIntersecting: boolean }) {
      calls.push('resume');
      this._isPaused = !entry.isIntersecting;
    },
    _renderRows(start: number, end: number) { calls.push('paint ' + start + '-' + end); },
  };
  const container = { clientWidth: 500, clientHeight: 300, isConnected: true, classList: { contains: () => true } };
  const terminal = {
    _core: { _renderService: service }, rows: 30,
    onWriteParsed(cb: () => void) { write = cb; return { dispose() { calls.push('unsubscribe write'); } }; },
    onRender(cb: () => void) { render = cb; return { dispose() { calls.push('unsubscribe render'); } }; },
  };
  const watch = watchTerminalPaint({ terminal, container } as any);
  return { calls, container, service, watch, write: () => write(), render: () => render() };
}

test('normal frame cancels fallback, stalled output coalesces and resumes the visible screen', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = setup();
  h.render();
  t.mock.timers.tick(200);
  assert.deepEqual(h.calls, []);
  h.service._isPaused = true;
  h.write();
  t.mock.timers.tick(70);
  h.write();
  t.mock.timers.tick(30);
  assert.deepEqual(h.calls, ['resume', 'paint 0-29']);
  h.watch.dispose();
});

test('hidden, detached and disposed terminals cannot repaint from a late timer', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = setup();
  h.container.classList.contains = () => false;
  t.mock.timers.tick(100);
  h.container.classList.contains = () => true;
  h.watch.expectPaint();
  h.container.isConnected = false;
  t.mock.timers.tick(100);
  h.container.isConnected = true;
  h.watch.expectPaint();
  h.watch.dispose();
  t.mock.timers.tick(100);
  assert.deepEqual(h.calls, ['unsubscribe write', 'unsubscribe render']);
});

test('activating a tab without new output can paint its existing buffer', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = setup();
  h.watch.cancel();
  t.mock.timers.tick(150);
  assert.deepEqual(h.calls, []);
  h.watch.expectPaint();
  t.mock.timers.tick(100);
  assert.deepEqual(h.calls, ['paint 0-29']);
  h.watch.dispose();
});
