import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { EDITOR_WINDOW_LABEL } from '../src/file-editor-events.ts';

const js = ts.transpile(readFileSync(new URL('../src/file-editor-window.ts', import.meta.url), 'utf8'),
  { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });

function fixture(existing: boolean, saved: string | null) {
  const actions: string[] = [];
  const timers: (() => Promise<void>)[] = [];
  const created: unknown[] = [];
  const editor = {
    async show() { actions.push('show'); },
    async setFocus() { actions.push('focus'); },
  };
  const deps: Record<string, unknown> = {
    './file-editor-events': { EDITOR_WINDOW_LABEL },
    '@tauri-apps/api/webviewWindow': {
      WebviewWindow: { async getByLabel(label: string) {
        assert.equal(label, EDITOR_WINDOW_LABEL);
        return existing ? editor : null;
      } },
    },
    './window-utils': { async createUtilityWindow(options: unknown) {
      created.push(options);
      existing = true;
    } },
  };
  const api: any = {};
  new Function('exports', 'require', 'localStorage', 'setTimeout', js)(
    api, (id: string) => deps[id],
    { getItem(key: string) { assert.equal(key, 'meterm-editor-window-size'); return saved; } },
    (callback: () => Promise<void>) => timers.push(callback),
  );
  return { open: api.openEditorWindow, created, actions, timers };
}

test('reuse an editor that appeared while the file bridge was opening it', async () => {
  const h = fixture(true, null);
  await h.open();
  assert.deepEqual(h.actions, ['show', 'focus']);
  assert.deepEqual(h.created, []);
  assert.equal(h.timers.length, 0);
});

test('editor opens at the saved or default size and shows after creation', async () => {
  for (const saved of [null, '{', '{"width":399,"height":700}', '{"width":1100,"height":720}']) {
    const h = fixture(false, saved);
    await h.open();
    const restored = saved === '{"width":1100,"height":720}';
    assert.deepEqual(h.created, [{
      label: 'editor', url: '?window=editor', title: 'MeTerm Editor',
      width: restored ? 1100 : 960, height: restored ? 720 : 680, resizable: true,
    }]);
    assert.deepEqual(h.actions, []);
    assert.equal(h.timers.length, 1);
    await h.timers[0]();
    assert.deepEqual(h.actions, ['show', 'focus']);
  }
});
