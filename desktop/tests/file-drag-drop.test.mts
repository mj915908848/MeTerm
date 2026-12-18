import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

test('one webview listener follows the active drawer and stops routing after close', async () => {
  const listeners: Function[] = [];
  const drops: unknown[] = [];
  const deps: Record<string, unknown> = {
    '@tauri-apps/api/webviewWindow': {
      getCurrentWebviewWindow: () => ({ onDragDropEvent: (fn: Function) => listeners.push(fn) }),
    },
    './app-state': { isMacPlatform: true },
    './file-transfer-control': {
      handleDragEvent: (ctx: unknown, payload: unknown, list: unknown) => drops.push([ctx, payload, list]),
    },
  };
  const js = ts.transpile(readFileSync(new URL('../src/file-drag-drop.ts', import.meta.url), 'utf8'),
    { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const api: any = {};
  new Function('exports', 'require', js)(api, (id: string) => deps[id]);
  api.initializeDragAndDrop();
  api.initializeDragAndDrop();
  assert.equal(listeners.length, 1);
  const payload = { type: 'drop', paths: ['/example.txt'] };
  for (const id of ['first', 'second']) {
    api.setActiveDropTarget({ context: () => id, listElement: id + '-list' });
    await listeners[0]({ payload });
  }
  api.setActiveDropTarget(null);
  await listeners[0]({ payload });
  assert.deepEqual(drops, [['first', payload, 'first-list'], ['second', payload, 'second-list']]);
});
