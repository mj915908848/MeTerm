import * as symbols from '../src/icons.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { hostNotesKey, LOCAL_HOST_KEY } from '../src/ai-host-notes.ts';

const js = ts.transpile(readFileSync(new URL('../src/terminal-tools.ts', import.meta.url), 'utf8'),
  { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });

class El {
  className = '';
  dataset: Record<string, string> = {};
  style = {};
  classList = { toggle() {} };
  children: El[] = [];
  parent?: El;
  onclick?: () => void;
  attrs: Record<string, string> = {};
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  contains(el: El) { return this.children.includes(el); }
  appendChild(el: El) { this.children.push(el); el.parent = this; }
  append(...els: El[]) { els.forEach(el => this.appendChild(el)); }
  replaceChildren() { this.children = []; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(el => el !== this); }
}

function harness() {
  const main = new El();
  const state = { supportsConnectionWorkflow: true, isHomeView: false, isGalleryView: false };
  const active = { tab: {}, id: 'web', kind: 'ssh', host: 'WEB', port: 2222 };
  const visible = { ai: false, files: false, monitor: false };
  function toggle(tool: keyof typeof visible) { visible[tool] = !visible[tool]; }
  const deps: Record<string, unknown> = {
    './app-state': state,
    './ai-capsule': { AICapsuleManager: { isChatSidebarOpen: () => visible.ai, toggleChatSidebar: () => toggle('ai') } },
    './ai-host-memory-editor': { createMemoryEditor: (key: string) => Object.assign(new El(), { key, hasDraft: () => true }) },
    './ai-host-notes': { hostNotesKey, LOCAL_HOST_KEY },
    './dock-panel': { createDockHeader: () => new El(), loadDockWidth: () => 280, attachDockResizer() {} },
    './drawer': { DrawerManager: {
      getInstance: () => ({ executorType: active.kind }), getServerInfo: () => active.host ? active : null,
    } },
    './file-manager-toggle': { isFileManagerOpen: () => visible.files, toggleFileManager: () => toggle('files') },
    './i18n': { t: (key: string) => key },
    './server-info-panel': { ServerInfoPanel: { isOpen: () => visible.monitor, close: () => { visible.monitor = false; } } },
    './tabs': { TabManager: { getActiveTab: () => active.tab, getActiveSessionId: () => active.id } },
    './terminal': { TerminalRegistry: { resizeAll() {} } },
  };
  const api: any = {};
  new Function('exports', 'require', 'document', 'requestAnimationFrame', js)(
    api, (id: string) => id === './icons' ? symbols : deps[id], { createElement: () => new El(), getElementById: () => main }, () => {},
  );
  function refresh() {
    const buttons: Record<string, El> = {};
    for (const tool of ['ai', 'files', 'monitor'] as const) {
      buttons[tool] = Object.assign(new El(), { onclick: () => toggle(tool) });
    }
    api.renderTerminalTools(buttons, refresh);
  }
  refresh();
  const button = (tool: string) => main.children[0]?.children.find(btn => btn.dataset.tool === tool);
  const editor = () => main.children[1]?.children[1] as El & { key: string };
  return { refresh, state, active, visible, button, editor, click: (tool: string) => button(tool)!.onclick!() };
}

test('rail opens one tool at a time and follows an external AI or file toggle', () => {
  const h = harness();
  h.click('monitor');
  h.click('ai');
  assert.deepEqual(h.visible, { ai: true, files: false, monitor: false });
  h.visible.files = true;
  h.refresh();
  assert.equal(h.visible.ai, false);
  assert.equal(h.button('files')!.attrs['aria-pressed'], 'true');
  h.click('files');
  assert.equal(h.visible.files, false);
  h.click('notes');
  h.visible.ai = true;
  h.refresh();
  assert.equal(h.editor(), undefined);
  assert.equal(h.button('ai')!.attrs['aria-pressed'], 'true');
  h.click('ai');
  assert.equal(h.visible.ai, false);
});

test('notes track pane identity and retain drafts without falling back to local for missing SSH metadata', () => {
  const h = harness();
  h.click('notes');
  const first = h.editor();
  assert.equal(first.key, 'web:2222');
  h.active.id = 'second';
  h.active.host = '';
  h.refresh();
  assert.equal(h.editor(), undefined);
  assert.equal(h.button('notes'), undefined);
  h.active.kind = 'local';
  h.refresh();
  assert.equal(h.editor().key, 'local');
  Object.assign(h.active, { id: 'web', kind: 'ssh', host: 'web' });
  h.refresh();
  assert.equal(h.editor(), first);
  h.active.tab = {};
  h.refresh();
  assert.equal(h.editor(), undefined);
  h.click('notes');
  assert.notEqual(h.editor(), first);
});

test('home and gallery hide the rail and stale buttons cannot open a tool on another pane', () => {
  const h = harness();
  const stale = h.button('files')!;
  h.active.id = 'different';
  stale.onclick!();
  assert.equal(h.visible.files, false);
  h.refresh();
  h.click('notes');
  assert.ok(h.editor());
  h.state.isHomeView = true;
  h.refresh();
  assert.equal(h.button('ai'), undefined);
  h.state.isHomeView = false;
  h.state.isGalleryView = true;
  h.refresh();
  assert.equal(h.button('files'), undefined);
});
