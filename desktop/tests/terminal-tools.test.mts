import { withControls } from './ui-fixture.mts';
import * as symbols from '../src/icons.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { hostNotesKey, LOCAL_HOST_KEY } from '../src/ai-host-notes.ts';

const js = ts.transpile(withControls(readFileSync(new URL('../src/terminal-tools.ts', import.meta.url), 'utf8')),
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
  let layingOut = false;
  const intermediate: string[] = [];
  function toggle(tool: keyof typeof visible) {
    if (!layingOut) intermediate.push(tool);
    visible[tool] = !visible[tool];
  }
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
    './server-info-panel': { ServerInfoPanel: { toggle: () => toggle('monitor'), isOpen: () => visible.monitor, close: () => { visible.monitor = false; } } },
    './tabs': { TabManager: { getActiveTab: () => active.tab, getActiveSessionId: () => active.id } },
    './terminal': { TerminalRegistry: {
      resizeAll() {},
      withToolLayout(change: () => void) {
        layingOut = true;
        try { change(); } finally { layingOut = false; }
      },
    } },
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
  return { search: (tool: string) => api.toggleTerminalTool('web', tool), refresh, state, active, visible, button, editor, intermediate, click: (tool: string) => button(tool)!.onclick!() };
}

test('rail keeps files independent when an inspector opens externally', () => {
  const h = harness();
  h.click('monitor');
  h.click('ai');
  assert.deepEqual(h.visible, { ai: true, files: false, monitor: false });
  h.visible.files = true;
  h.refresh();
  assert.equal(h.visible.ai, true);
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

test('files stay active across all inspector switches and do not reset notes', () => {
  const h = harness();
  h.click('files');
  for (const tool of ['ai', 'monitor', 'notes']) {
    h.click(tool);
    assert.equal(h.visible.files, true);
    assert.equal(h.button('files')!.attrs['aria-pressed'], 'true');
    for (const other of ['ai', 'monitor', 'notes']) {
      assert.equal(h.button(other)!.attrs['aria-pressed'], String(tool === other));
    }
  }
  const editor = h.editor();
  assert.ok(editor);
  for (let i = 0; i < 10; i++) {
    h.click('files');
    assert.equal(h.editor(), editor);
    assert.equal(h.visible.files, i % 2 === 1);
  }
  h.click('notes');
  assert.equal(h.editor(), undefined);
  assert.equal(h.visible.files, true);
  assert.deepEqual(h.intermediate, []);
});

test('tool layout fits only the final grid and repaints changed dimensions before returning', () => {
  const source = ts.transpile(readFileSync(new URL('../src/terminal.ts', import.meta.url), 'utf8'),
    { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const api: any = {};
  const fits: number[] = [];
  const paints: number[][] = [];
  let width = 86;
  const terminal = { cols: 86, rows: 24, _core: { _renderService: {
    _renderRows: (start: number, end: number) => paints.push([start, end]),
  } } };
  const deps: Record<string, unknown> = {
    './terminal-patches': { patchCanvasTextRendering() {} },
    './app-state': { isMacPlatform: true },
    './terminal-resize': { scheduleResize() { fits.push(width); terminal.cols = width; } },
  };
  new Function('exports', 'require', 'setInterval', source)(api, (id: string) => deps[id] ?? {}, () => {});
  const registry = api.TerminalRegistry;
  registry.terminals.set('local', { terminal, container: { classList: { contains: (name: string) => name === 'active' } } });
  for (const finalWidth of [86, 99, 131]) {
    registry.withToolLayout(() => {
      width = 131;
      registry.resizeAll();
      width = finalWidth;
      registry.resizeAll();
    });
  }
  assert.deepEqual(fits, [86, 99, 131]);
  assert.deepEqual(paints, [[0, 23], [0, 23]]);

  // Closing the inspector from its header bypasses the tool rail.
  width = 86;
  registry.resizeAll();
  registry.resizeAll();
  assert.deepEqual(paints, [[0, 23], [0, 23], [0, 23]]);
  terminal._core._renderService._renderRows = () => { throw new Error('renderer disposed'); };
  width = 99;
  assert.doesNotThrow(() => registry.resizeAll());
  assert.equal(terminal.cols, 99);
});

test('search and rail share one layout transaction and ignore commands for the previous pane', () => {
  const h = harness();
  h.click('ai');
  h.search('files');
  assert.deepEqual(h.visible, { ai: true, files: true, monitor: false });
  h.active.id = 'other';
  h.search('ai');
  assert.equal(h.visible.ai, true);
  assert.deepEqual(h.intermediate, []);
});

test('committing the AI sidebar updates the PTY immediately, unlike drag frames', () => {
  const source = ts.transpile(readFileSync(new URL('../src/terminal-resize.ts', import.meta.url), 'utf8')
    .replace('import.meta.env.PROD', 'false'), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const api: any = {};
  const sent: number[] = [];
  const deps: Record<string, unknown> = {
    './viewer-mirror': { isMirrored: () => false },
    './protocol': { encodeResize: (cols: number) => cols },
    './terminal-transport': { sendToTerminal: (_: unknown, cols: number) => sent.push(cols) },
  };
  new Function('exports', 'require', 'setTimeout', 'clearTimeout', source)(
    api, (id: string) => deps[id] ?? {}, () => 1, () => {});
  const generations = new Map();
  let width = 89;
  const terminal = { cols: 129, rows: 24, buffer: { active: { baseY: 0, viewportY: 0 } },
    refresh() {}, scrollToBottom() {} };
  const mt = { id: 'shell', terminal, transport: { connected: true }, settleTimers: [],
    container: { classList: { contains: () => true }, querySelector: () => null,
      getBoundingClientRect: () => ({ width: 820, height: 500 }) },
    fitAddon: { fit() { terminal.cols = width; } } };
  api.scheduleResize(mt, generations, 'commit');
  assert.deepEqual(sent, [89]);
  api.scheduleResize(mt, generations, 'commit');
  width = 96;
  api.scheduleResize(mt, generations);
  assert.equal(terminal.cols, 96);
  assert.deepEqual(sent, [89]);
  width = 129;
  api.scheduleResize(mt, generations, 'commit');
  assert.deepEqual(sent, [89, 129]);
});
