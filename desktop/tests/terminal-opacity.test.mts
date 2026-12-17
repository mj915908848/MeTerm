import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

test('canvas opacity restores replaced canvases and resets an existing renderer at 100%', () => {
  const js = ts.transpile(readFileSync(new URL('../src/terminal-patches.ts', import.meta.url), 'utf8'),
    { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const api: any = {};
  let replace: () => void;
  class Observer {
    constructor(callback: () => void) { replace = callback; }
    observe() {}
    disconnect() {}
  }
  new Function('exports', 'require', 'MutationObserver', js)(api, () => ({}), Observer);
  const painted: number[] = [];
  const first = { globalAlpha: 0.5, fillRect() { painted.push(this.globalAlpha); } };
  const original = first.fillRect;
  let ctx = { ...first };
  const previous = ctx;
  const container = { querySelector: () => ({ getContext: () => ctx }) };
  for (const opacity of [0.2, 0.6]) {
    api.patchCanvasBgOpacity(container, opacity);
    ctx.fillRect();
    assert.equal(ctx.globalAlpha, 0.5);
  }
  ctx = { globalAlpha: 1, fillRect: original };
  replace!();
  assert.equal(previous.fillRect, original);
  ctx.fillRect();
  api.patchCanvasBgOpacity(container, 1);
  assert.equal(ctx.fillRect, original);
  ctx.fillRect();
  assert.deepEqual(painted, [0.1, 0.3, 0.6, 1]);
});
