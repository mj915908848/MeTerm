import * as symbols from '../src/icons.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function element() {
  return Object.assign(new EventTarget(), {
    style: {}, value: '', innerHTML: '', textContent: '', scrollTop: 0, clientHeight: 150,
    appendChild() {}, remove() {}, querySelectorAll: () => [],
  });
}

function load(name: string) {
  const js = ts.transpile(readFileSync(new URL('../src/' + name + '.ts', import.meta.url), 'utf8'),
    { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const exports: any = {};
  const deps = { isMacPlatform: true, settings: { language: 'en' }, ...symbols,
    formatSize: String, escapeHtml: String };
  new Function('exports', 'require', 'document', js)(exports, () => deps, { createElement: element });
  return exports;
}

function table() {
  const ui = load('file-list-ui');
  const input = element();
  const scroller = Object.assign(element(), { querySelector: () => input });
  const body = Object.assign(element(), { closest: (sel: string) => sel === '.file-list' ? scroller : null });
  let anchor: string | null = null;
  const ctx = {
    listElement: body, currentPath: '/var', selectedFiles: new Set<string>(), statusBarElement: element(),
    setLastClickedFile(name: string | null) { anchor = name; }, getLastClickedFile: () => anchor,
    files: ['app.log', 'x.txt', 'boot.LOG'].map(name => ({ name, size: 3, mtime: 1, is_dir: false })),
  };
  ui.renderFileList(ctx);
  return { ui, ctx, body, input, filter(q: string) { input.value = q; ui.applyFileListFilter(body, q); },
    names: () => ui.getVirtualFileList(body).map(f => f.name) };
}

test('filter survives refresh and sorting, a new directory clears the input and anchor', () => {
  const { ui, ctx, filter, input, names } = table();
  filter(' LOG ');
  assert.deepEqual(names(), ['app.log', 'boot.LOG']);
  assert.equal(ctx.statusBarElement.textContent, '2 of 3 items');
  ui.renderFileList({ ...ctx, sortColumn: 'name', sortDirection: 'desc' });
  assert.deepEqual(names(), ['boot.LOG', 'app.log']);
  ui.renderFileList({ ...ctx, files: ctx.files.slice(1) });
  assert.deepEqual(names(), ['boot.LOG']);
  ctx.setLastClickedFile('boot.LOG');
  ui.renderFileList({ ...ctx, currentPath: '/tmp' });
  assert.equal(input.value, '');
  assert.equal(ctx.getLastClickedFile(), null);
  assert.equal(names().length, 3);
});

test('hidden files leave the batch selection, broadening the filter restores no selections', () => {
  const { ctx, filter, names } = table();
  ctx.selectedFiles.add('app.log');
  ctx.selectedFiles.add('x.txt');
  ctx.setLastClickedFile('x.txt');
  filter('log');
  assert.deepEqual([...ctx.selectedFiles], ['app.log']);
  assert.equal(ctx.getLastClickedFile(), null);
  filter('login');
  assert.equal(ctx.selectedFiles.size, 0);
  assert.deepEqual(names(), []);
  filter('lo');
  assert.equal(names().length, 2);
  filter('');
  assert.equal(names().length, 3);
  assert.equal(ctx.selectedFiles.size, 0);
});

test('bulk selection size takes a single pass over a large listing', () => {
  const { ui } = table();
  const statusBarElement = element();
  let reads = 0;
  const files = Array.from({ length: 10000 }, (_, i) => ({
    get name() { reads++; return String(i); }, size: 2, is_dir: i === 0,
  }));
  const selectedFiles = new Set(files.map(f => f.name));
  reads = 0;
  ui.updateStatusBar({ files, statusBarElement, selectedFiles });
  assert.equal(statusBarElement.textContent, '10000 selected · 19998');
  assert.ok(reads <= files.length);
});

test('sidebar invalidates old hits before debounce and ignores IME Enter', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { SidebarSearchController } = load('file-sidebar-search');
  const input = element();
  const callbacks: Function[] = [];
  const cancelled: string[] = [];
  const revealed: string[] = [];
  const fm = { searchFiles(_root, _query, _id, cb) { callbacks.push(cb); }, cancelSearch(id) { cancelled.push(id); } };
  const search = new SidebarSearchController({
    input, clearBtn: element(), resultsContainer: element(), treeContainer: element(), rowEl: element(),
    getFileManager: () => fm, getRootPath: () => '/srv', revealPath: p => revealed.push(p),
  });
  const type = (value: string) => { input.value = value; input.dispatchEvent(new Event('input')); };
  const enter = (isComposing = false) => input.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter', isComposing }));
  type('a');
  t.mock.timers.tick(250);
  callbacks[0]({ hits: [{ name: 'a', path: '/srv/a' }] });
  type('b');
  assert.equal(cancelled.length, 1);
  callbacks[0]({ hits: [{ name: 'aa', path: '/srv/aa' }] });
  enter();
  assert.deepEqual(revealed, []);
  t.mock.timers.tick(250);
  callbacks[1]({ hits: [{ name: 'b', path: '/srv/b' }], done: true });
  enter(true);
  assert.deepEqual(revealed, []);
  enter();
  assert.deepEqual(revealed, ['/srv/b']);
  assert.equal(input.value, '');
  search.destroy();
});
