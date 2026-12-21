import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

test('file rail toggles use one layout item and leave toolbar refresh to the rail', () => {
  const frames: (() => void)[] = [];
  const mounted: unknown[] = [];
  const main = {
    querySelector: () => null,
    insertBefore(el: any) { mounted.push(el); el.parentElement = main; },
  };
  let resizes = 0;
  const deps: Record<string, unknown> = {
    './themes': { loadSettings: () => ({ fileManagerMode: 'sidebar' }) },
    './drawer': { DrawerManager: { isOpen: () => false } },
    './terminal': { TerminalRegistry: { resizeAll: () => resizes++, withToolLayout: (change: () => void) => change() } },
    './tabs': { TabManager: { getActiveSessionId: () => 'ssh' } },
    './server-info-panel': { ServerInfoPanel: { isOpen: () => false } },
  };
  function load(name: string) {
    const js = ts.transpile(readFileSync(new URL('../src/' + name + '.ts', import.meta.url), 'utf8'),
      { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
    const api: any = {};
    new Function('exports', 'require', 'window', 'document', 'requestAnimationFrame', js)(
      api, (id: string) => deps[id], { addEventListener() {} }, { getElementById: () => main },
      (fn: () => void) => frames.push(fn),
    );
    return api;
  }
  const sidebar = load('file-sidebar');
  deps['./file-sidebar'] = sidebar;
  const { toggleFileManager } = load('file-manager-toggle');
  const element = { style: { display: 'none' }, classList: new Set<string>() };
  const classes = element.classList;
  const panel = { ...element, classList: { add: classes.add.bind(classes), remove: classes.delete.bind(classes) } };
  sidebar.SidebarManager.sidebars.set('ssh', { element: panel, rootLoaded: true, isOpen: false });
  toggleFileManager('ssh', 'rail');
  assert.deepEqual(mounted, [panel]);
  assert.ok(classes.has('open'));
  toggleFileManager('ssh', 'rail');
  assert.equal(panel.style.display, 'none');
  assert.equal(resizes, 2);
  sidebar.SidebarManager.show('ssh');
  assert.ok(classes.has('open'));
  sidebar.SidebarManager.hideAll();
  assert.equal(frames.length, 0);
  toggleFileManager('ssh');
  assert.equal(frames.length, 1, 'external toggles still request a toolbar refresh');
});

test('losing focus ends file sidebar dragging without resizing on subsequent pointer moves', () => {
  const window = Object.assign(new EventTarget(), { innerWidth: 1200 });
  const document = Object.assign(new EventTarget(), {
    documentElement: { matches: () => true },
    body: { style: { cursor: '', userSelect: '' } },
  });
  const saved: number[] = [];
  let fits = 0;
  const deps: Record<string, unknown> = {
    './themes': { updateSettings: ({ sidebarWidth }: { sidebarWidth: number }) => saved.push(sidebarWidth) },
    './terminal': { TerminalRegistry: { resizeAll: () => fits++ } },
  };
  const js = ts.transpile(readFileSync(new URL('../src/file-sidebar.ts', import.meta.url), 'utf8'),
    { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const api: any = {};
  new Function('exports', 'require', 'window', 'document', js)(api, (id: string) => deps[id], window, document);
  const handle = new EventTarget();
  const classes = new Set<string>();
  const instance = {
    width: 300, resizeHandle: handle,
    element: { classList: { add: classes.add.bind(classes), remove: classes.delete.bind(classes) }, style: { setProperty() {} } },
  };
  api.SidebarManager.updateBreadcrumb = () => {};
  api.SidebarManager.setupResizeHandle(instance);
  const down = (button: number) => handle.dispatchEvent(Object.assign(new Event('mousedown'), { button, clientX: 800 }));
  const move = (clientX: number) => document.dispatchEvent(Object.assign(new Event('mousemove'), { clientX }));
  down(2);
  assert.equal(classes.size, 0);
  down(0);
  move(840);
  assert.equal(instance.width, 340);
  window.dispatchEvent(new Event('blur'));
  move(720);
  document.dispatchEvent(new Event('mouseup'));
  assert.equal(instance.width, 340);
  assert.equal(classes.size, 0);
  assert.deepEqual(document.body.style, { cursor: '', userSelect: '' });
  assert.deepEqual(saved, [340]);
  assert.equal(fits, 1);
  down(0);
  move(780);
  document.dispatchEvent(new Event('mouseup'));
  window.dispatchEvent(new Event('blur'));
  assert.deepEqual(saved, [340, 320]);
  assert.equal(fits, 2);
});

test('open file layout follows its session, not the last tab to change the default', () => {
  const trees = new Set(['one', 'two']);
  const drawers = new Set<string>();
  const fits: string[] = [];
  let active = 'one';
  let mode = 'sidebar';
  function panel(open: Set<string>) {
    return {
      has: () => true, mountTo() {}, isOpen: (id: string) => open.has(id),
      toggle(id: string) { if (open.has(id)) open.delete(id); else open.add(id); },
    };
  }
  const deps: Record<string, unknown> = {
    './themes': {
      loadSettings: () => ({ fileManagerMode: mode }),
      updateSettings: (v: { fileManagerMode: string }) => { mode = v.fileManagerMode; },
    },
    './terminal': { TerminalRegistry: { withToolLayout(change: () => void) {
      change();
      assert.notEqual(trees.has(active), drawers.has(active));
      fits.push(active);
    } } },
    './tabs': { TabManager: { getActiveSessionId: () => active } },
    './drawer': { DrawerManager: panel(drawers) },
    './file-sidebar': { SidebarManager: panel(trees) },
  };
  const js = ts.transpile(readFileSync(new URL('../src/file-manager-toggle.ts', import.meta.url), 'utf8'),
    { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const api: any = {};
  new Function('exports', 'require', 'document', js)(api, (id: string) => deps[id],
    { getElementById: () => ({}), dispatchEvent() {} });
  api.switchFileManagerMode('one');
  assert.equal(mode, 'drawer');
  assert.equal(api.fileManagerModeFor('one'), 'drawer');
  assert.equal(api.fileManagerModeFor('two'), 'sidebar');
  active = 'two';
  api.switchFileManagerMode('one');
  assert.equal(api.isFileManagerOpen('two'), true);
  api.switchFileManagerMode('two');
  api.switchFileManagerMode('two');
  assert.deepEqual(fits, ['one', 'two', 'two']);
  assert.equal(api.fileManagerModeFor('one'), 'drawer');
  assert.equal(api.fileManagerModeFor('two'), 'sidebar');
});
