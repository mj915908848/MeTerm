import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as model from '../src/workspace-model.ts';

const js = ts.transpile(readFileSync(new URL('../src/workspaces.ts', import.meta.url), 'utf8'),
  { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });

function boot() {
  const nodes: any[] = [];
  const storage = new Map<string, string>();
  const opened: model.Workspace[] = [];
  const document = {
    dispatchEvent() {},
    querySelector: () => null,
    body: { append() {} },
    createElement(tag: string) {
      const node = { tag, value: '', style: {}, append() {}, replaceChildren() {}, setAttribute() {},
        addEventListener() {}, close() {}, showModal() {}, focus() {} };
      nodes.push(node);
      return node;
    },
  };
  const deps: Record<string, unknown> = {
    './app-state': { isMacPlatform: true },
    './i18n': { t: (key: string) => key },
    './workspace-model': model,
    './workspace-sessions': {
      restoreWorkspace: async (item: model.Workspace) => { opened.push(item); },
    },
    '@tauri-apps/plugin-dialog': { confirm: async () => false },
  };
  const api: any = {};
  new Function('exports', 'require', 'document', 'localStorage', js)(
    api, (id: string) => deps[id], document,
    { getItem: (key: string) => storage.get(key) ?? null, setItem: storage.set.bind(storage) },
  );
  api.openHostWorkspace(['a', 'b', 'c'].map(name => ({ name, host: name, username: 'ops', port: 22 })));
  return {
    opened, storage, name: nodes.find(n => n.tag === 'input'),
    click: (key: string) => nodes.find(n => n.textContent === key).onclick(),
    save: () => nodes.find(n => n.tag === 'form').onsubmit({ preventDefault() {} }),
  };
}

test('host preview and save stay offline and declining overwrite preserves the original layout', async () => {
  const h = boot();
  h.name.value = 'prod';
  h.click('wsPairs');
  await h.save();
  const key = 'meterm-workspace-v1:prod';
  const original = h.storage.get(key)!;
  assert.equal(model.decodeWorkspace(original)?.tabs.length, 2);
  h.click('wsSeparate');
  await h.save();
  assert.equal(h.storage.get(key), original);
  assert.equal(h.opened.length, 0);
});

test('open now restores the selected layout without requiring a name or storing it', () => {
  const h = boot();
  h.click('wsSeparate');
  h.click('wsOpenNow');
  assert.equal(h.opened.length, 1);
  assert.equal(h.opened[0].tabs.length, 3);
  assert.equal(h.storage.size, 0);
});
