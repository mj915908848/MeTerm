import assert from 'node:assert/strict';
import test from 'node:test';
import { watchCanvasSize, watchTerminalPaint } from '../src/terminal-paint.ts';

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

test('a late text bitmap resize paints once before compositing without fitting again', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'MutationObserver');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'MutationObserver', previous);
    else Reflect.deleteProperty(globalThis, 'MutationObserver');
  });
  let notify: (records: unknown[]) => void;
  const screen = {};
  Object.defineProperty(globalThis, 'MutationObserver', { configurable: true, value: class {
    constructor(cb: typeof notify) { notify = cb; }
    observe(element: unknown, options: unknown) {
      assert.equal(element, screen);
      assert.deepEqual(options, { subtree: true, attributeFilter: ['width', 'height'] });
    }
  } });
  const h = setup();
  const mt = {
    container: Object.assign(h.container, { querySelector: () => screen }),
    terminal: { rows: 30, _core: { _renderService: h.service } },
    canvasAddon: {}, ended: false,
  };
  watchCanvasSize(mt as any);
  const text = { target: { classList: { contains: (name: string) => name === 'xterm-text-layer' } } };
  notify!([{ target: { classList: { contains: () => false } } }]);
  assert.deepEqual(h.calls, []);
  notify!([text, text]);
  assert.deepEqual(h.calls, ['paint 0-29']);
  h.container.classList.contains = () => false;
  notify!([text]);
  h.container.classList.contains = () => true;
  mt.ended = true;
  notify!([text]);
  assert.deepEqual(h.calls, ['paint 0-29']);
  h.watch.dispose();
});
