import { withControls } from './ui-fixture.mts';
/**
 * The home page's connection manager: list on the left, selection on the right.
 *
 * What is pinned here is the interaction Jie asked for: on this page a single
 * click only *highlights* a row (connecting on click was too easy to trigger by
 * accident) and the right pane stays as it is; "edit" in the row menu opens the
 * connection's form straight away. Double-click or Enter connects, ⌘/Ctrl/Shift-
 * click select several (moved or deleted from the row menu), "home" goes back to
 * the start content, and an unsaved form is not thrown away without asking.
 */
import * as shortcuts from '../src/shortcuts.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as selection from '../src/connection-selection.ts';

type Listener = (event: any) => void;

class El {
  children: El[] = [];
  parent: El | null = null;
  innerHTML = '';
  textContent = '';
  title = '';
  placeholder = '';
  type = '';
  value = '';
  id = '';
  tabIndex = -1;
  scrollTop = 0;
  hidden = false;
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  style: Record<string, string> = {};
  onclick?: (event?: any) => void;
  listeners: Record<string, Listener[]> = {};
  #classes = new Set<string>();
  classList = {
    add: (c: string) => { this.#classes.add(c); },
    remove: (c: string) => { this.#classes.delete(c); },
    toggle: (c: string, force?: boolean) => {
      const on = force === undefined ? !this.#classes.has(c) : force;
      if (on) this.#classes.add(c); else this.#classes.delete(c);
      return on;
    },
    contains: (c: string) => this.#classes.has(c),
  };
  get className(): string { return [...this.#classes].join(' '); }
  set className(value: string) { this.#classes = new Set(value.split(/\s+/).filter(Boolean)); }
  get isConnected(): boolean { return true; }
  appendChild(el: El): El { el.parent?.removeChild(el); this.children.push(el); el.parent = this; return el; }
  append(...els: El[]): void { for (const el of els) this.appendChild(el); }
  removeChild(el: El): void { this.children = this.children.filter((c) => c !== el); el.parent = null; }
  replaceChildren(...els: El[]): void { for (const c of [...this.children]) this.removeChild(c); this.append(...els); }
  setAttribute(key: string, value: string): void { this.attrs[key] = value; }
  contains(el?: El): boolean { return !!el && (el === this || this.children.some(c => c.contains(el))); }
  insertBefore(el: El, before: El): void {
    el.parent?.removeChild(el);
    this.children.splice(this.children.indexOf(before), 0, el);
    el.parent = this;
  }
  prepend(el: El): void { this.children.unshift(el); el.parent = this; }
  get parentElement() { return this.parent; }
  querySelector(selector: string): El | null {
    if (selector === '.hsr-name' && this.classList.contains('hcm-home')) return new El();
    if (selector.startsWith('.home-side-row[data-key=')) {
      return this.children.find(c => selector === `.home-side-row[data-key="${c.dataset.key}"]`) ?? null;
    }
    return null;
  }
  scrollIntoView(): void {}
  querySelectorAll(): El[] { return []; }
  addEventListener(type: string, fn: Listener): void { (this.listeners[type] ??= []).push(fn); }
  removeEventListener(): void {}
  focused = false;
  focus(): void { this.focused = true; }
}

function findAll(root: El, name: string): El[] {
  const out: El[] = [];
  for (const child of root.children) {
    if (child.className.split(' ').includes(name)) out.push(child);
    out.push(...findAll(child, name));
  }
  return out;
}

const SSH_A = { name: 'web-01', host: '10.0.3.17', port: 22, username: 'root', authMethod: 'key' };
const ITEMS = [
  { type: 'ssh', key: 'ssh:web-01', name: 'web-01', detail: 'root@10.0.3.17:22', raw: SSH_A },
  { type: 'ssh', key: 'ssh:db-01', name: 'db-01', detail: 'dba@10.0.3.30:22', raw: { ...SSH_A, name: 'db-01' } },
];

function boot(options: { confirm?: boolean; desktop?: boolean; library?: boolean } = {}) {
  const h = {
    renderCalls: [] as any[],
    connected: [] as string[],
    forms: [] as { prefill: any; dirty: boolean; onSaved: (c: any) => void }[],
    deleted: [] as string[][],
    moved: [] as { keys: string[]; group: string | null }[],
    confirms: 0,
    menu: [] as { label: string; onPick: () => void; danger?: boolean }[],
    start: new El(),
    root: null as unknown as El,
  };
  const mocks: Record<string, any> = {
    './i18n': { t: (key: string) => key },
    './shortcuts': shortcuts,
    './app-state': { supportsConnectionWorkflow: options.desktop, settings: { language: 'zh' } },
    './overlay-scrollbar': { createOverlayScrollbar: () => {} },
    './home-side': { renderSidebarList: (_l: El, _h: El, query: string, deps: any) => { h.renderCalls.push({ query, deps }); } },
    './home-dashboard-left': {
      collectAllConnections: () => ITEMS,
      renderStartLists: () => {},
      setStartEditDelegate: () => {},
      editConnection: () => {},
      escapeHtml: (s: string) => s,
      handleConnectionClick: (item: any) => { h.connected.push(item.key); },
      handleDeleteConnections: async (keys: string[]) => { h.deleted.push([...keys]); },
      showGroupContextMenu: () => {},
      showGroupModal: () => {},
      showActionMenu: (_a: El, entries: any[]) => { h.menu = entries; },
    },
    './connection-groups': {
      assignConnectionsToGroup: (keys: string[], group: string | null) => { h.moved.push({ keys: [...keys], group }); },
      createGroup: () => {},
      loadGroupColors: () => ({}),
      loadGroupMap: () => ({}),
      loadGroupOrder: () => ['prod'],
      setGroupColor: () => {},
      sshKey: (name: string) => `ssh:${name}`,
      visibleGroupName: (s: string | undefined) => s ?? null,
    },
    '../src-tauri/icons/icon.svg': { default: 'icon.svg' },
    './icons': { icon: (name: string) => `<svg data-icon="${name}"></svg>` },
    './group-sort-menu': { showGroupSortMenu: () => {} },
    './connection-sort': { UNGROUPED_GROUP: '__ungrouped__' },
    './connection-drag': { attachConnectionDrag: () => () => {} },
    './connection-selection': selection,
    './ssh': {
      createEmbeddedSSHForm: (prefill: any, onSaved: (c: any) => void) => {
        const entry = { prefill, dirty: false, onSaved };
        h.forms.push(entry);
        const el = new El();
        el.className = 'ssh-form-embedded';
        return { el, isDirty: () => entry.dirty };
      },
      loadRecentConnections: () => [],
    },
    '@tauri-apps/plugin-dialog': { confirm: async () => { h.confirms++; return options.confirm ?? false; } },
  };
  const code = ts.transpileModule(
    withControls(readFileSync(new URL('../src/home-connection-manager.ts', import.meta.url), 'utf8')),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 } },
  ).outputText;
  const exports: any = {};
  vm.runInNewContext(code, {
    exports,
    Promise,
    CustomEvent: class { type: string; constructor(type: string) { this.type = type; } },
    CSS: { escape: (s: string) => s },
    document: { createElement: () => new El(), dispatchEvent: () => {} },
    requestAnimationFrame: () => 0,
    require: (s: string) => {
      if (!mocks[s]) throw new Error(`unexpected import ${s}`);
      return mocks[s];
    },
  });
  h.root = exports.createConnectionManager(h.start, options.library ? () => {} : undefined);
  return { h, mod: exports };
}

const deps = (h: any) => h.renderCalls[h.renderCalls.length - 1].deps;
const detail = (h: any): El => findAll(h.root, 'hcm-detail-pane')[0];
const buttonIn = (root: El, label: string): El => findAll(root, 'ssh-btn').find((b) => b.textContent === label)!;
const flush = () => new Promise((resolve) => setImmediate(resolve));
const plain = { toggle: false, range: false };
const visible = ITEMS.map((i) => i.key);

test('with nothing selected the right pane shows the start content', () => {
  const { h } = boot();
  assert.equal(detail(h).children[0], h.start);
  assert.ok(findAll(h.root, 'hcm-home')[0].classList.contains('active'), '"home" is the current entry');
});

test('a plain click only highlights the row; the right pane stays and nothing connects', async () => {
  const { h } = boot();
  assert.equal(deps(h).onRowClick(ITEMS[0], plain, visible), false, 'the list must not run its own connect');
  await flush();
  assert.deepEqual(h.connected, [], 'a click on this page never opens a session');
  assert.equal(deps(h).getSelectedKey(), 'ssh:web-01');
  assert.equal(detail(h).children[0], h.start, 'the right pane keeps what it showed');
  assert.equal(h.forms.length, 0);
});

test('"edit" in the row menu opens the form directly; cancel shows the view, save keeps it', async () => {
  const { h, mod } = boot();
  deps(h).onEdit(ITEMS[0]);
  await flush();
  assert.equal(h.forms.length, 1, 'the SSH form is embedded in the right pane');
  assert.equal(h.forms[0].prefill, SSH_A);
  assert.equal(deps(h).getSelectedKey(), 'ssh:web-01', 'the edited row is highlighted');

  buttonIn(detail(h), '取消').onclick!();
  await flush();
  assert.equal(findAll(detail(h), 'ssh-form-embedded').length, 0);
  assert.equal(findAll(detail(h), 'hcm-facts').length, 1);

  buttonIn(detail(h), 'sshConnectBtn').onclick!();
  assert.deepEqual(h.connected, ['ssh:web-01'], 'the view\'s connect button opens it');

  // Duplicate and delete sit behind "⋯".
  findAll(detail(h), 'hcm-icon-btn').find((b) => b.title === '更多')!.onclick!();
  h.menu.find((m) => m.danger)!.onPick();
  assert.deepEqual(h.deleted, [['ssh:web-01']]);

  buttonIn(detail(h), 'homeEditConnection').onclick!();
  await flush();
  h.forms[1].onSaved({ name: 'web-01' });
  mod.refreshConnectionManager(); // what the save's 'ssh-connections-changed' does in the app
  assert.equal(findAll(detail(h), 'hcm-facts').length, 1, 'saving returns to the view');
  assert.equal(deps(h).getSelectedKey(), 'ssh:web-01');
});

test('clicking another row while a form is open leaves the form alone', async () => {
  const { h } = boot();
  deps(h).onEdit(ITEMS[0]);
  await flush();
  deps(h).onRowClick(ITEMS[1], plain, visible);
  await flush();
  assert.equal(deps(h).getSelectedKey(), 'ssh:db-01');
  assert.equal(findAll(detail(h), 'ssh-form-embedded').length, 1, 'the form for web-01 is still there');
  assert.equal(h.forms.length, 1);
});

test('"back" in the detail pane goes back to the start content', async () => {
  const { h } = boot();
  deps(h).onEdit(ITEMS[0]);
  await flush();
  findAll(detail(h), 'hcm-back')[0].onclick!();
  await flush();
  assert.equal(deps(h).getSelectedKey(), null);
  assert.equal(detail(h).children[0], h.start);
});

test('"home" goes back to the start content', async () => {
  const { h } = boot();
  deps(h).onEdit(ITEMS[0]);
  await flush();
  const home = findAll(h.root, 'hcm-home')[0];
  assert.ok(!home.classList.contains('active'));
  home.onclick!();
  await flush();
  assert.equal(deps(h).getSelectedKey(), null);
  assert.equal(detail(h).children[0], h.start);
  assert.ok(home.classList.contains('active'));
});

test('double-click connects', () => {
  const { h } = boot();
  deps(h).onRowActivate(ITEMS[1]);
  assert.deepEqual(h.connected, ['ssh:db-01']);
});

test('several picked rows are highlighted and handed to the row menu; the right pane stays', async () => {
  const { h } = boot();
  deps(h).onRowClick(ITEMS[0], plain, visible);
  await flush();
  deps(h).onRowClick(ITEMS[1], { toggle: true, range: false }, visible);
  await flush();
  assert.deepEqual([...deps(h).getSelection()], ['ssh:web-01', 'ssh:db-01']);
  assert.ok(deps(h).isRowSelected('ssh:db-01'));
  assert.equal(detail(h).children[0], h.start);
});

test('unsaved edits are not thrown away without asking', async () => {
  const { h } = boot({ confirm: false });
  deps(h).onEdit(ITEMS[0]);
  await flush();
  h.forms[0].dirty = true;
  deps(h).onEdit(ITEMS[1]);
  await flush();
  assert.equal(h.confirms, 1, 'switching away from a dirty form asks first');
  assert.equal(deps(h).getSelectedKey(), 'ssh:web-01', 'declining keeps the form and its selection');
  assert.equal(h.forms.length, 1);
});

test('"+" → new SSH connection opens an empty form in the right pane, and saving selects the new connection', async () => {
  const { h } = boot();
  findAll(h.root, 'hcm-icon-btn').find((b) => b.title === '新建')!.onclick!();
  h.menu.find((m) => m.label === '新建 SSH 连接')!.onPick();
  await flush();
  assert.equal(h.forms.length, 1);
  assert.equal(h.forms[0].prefill, undefined);
  h.forms[0].onSaved({ name: 'web-01' });
  assert.equal(deps(h).getSelectedKey(), 'ssh:web-01');
});

test('desktop selection opens host details without connecting or discarding an active form', async () => {
  const { h } = boot({ desktop: true });
  deps(h).onRowClick(ITEMS[0], plain, visible);
  assert.equal(findAll(detail(h), 'hcm-facts').length, 1);
  assert.ok(buttonIn(detail(h), '主机备忘与 AI 记忆'));
  assert.deepEqual(h.connected, []);
  deps(h).onEdit(ITEMS[0]);
  await flush();
  h.forms[0].dirty = true;
  deps(h).onRowClick(ITEMS[1], plain, visible);
  assert.equal(findAll(detail(h), 'ssh-form-embedded').length, 1);
  assert.equal(h.forms[0].prefill, SSH_A);
});

test('desktop multi-selection offers batch commands without connecting', async () => {
  const { h } = boot({ desktop: true });
  const btn = findAll(h.root, 'hcm-batch')[0];
  deps(h).onRowClick(ITEMS[0], plain, visible);
  assert.equal(btn.hidden, true);
  deps(h).onRowClick(ITEMS[1], { toggle: true, range: false }, visible);
  assert.equal(btn.hidden, false);
  assert.deepEqual(h.connected, []);
  assert.equal(findAll(boot().h.root, 'hcm-batch').length, 0);
});

test('desktop Back restores the overview scroll position and keyboard selection without connecting', async () => {
  const { h } = boot({ desktop: true, library: true });
  const list = findAll(h.root, 'hcm-list')[0];
  const row = new El();
  row.dataset.key = ITEMS[1].key;
  list.append(row);
  h.start.scrollTop = 860;
  deps(h).library.details(ITEMS[1]);
  await flush();
  h.start.scrollTop = 0;
  findAll(detail(h), 'hcm-back')[0].onclick!();
  await flush();
  assert.equal(h.start.scrollTop, 860);
  assert.equal(list.focused, true);
  assert.equal(deps(h).getSelectedKey(), ITEMS[1].key);
  assert.deepEqual(h.connected, []);
});

test('declining Back in a dirty SSH form leaves the editor in place', async () => {
  const { h } = boot({ desktop: true, library: true, confirm: false });
  deps(h).onEdit(ITEMS[0]);
  await flush();
  h.forms[0].dirty = true;
  findAll(detail(h), 'hcm-back')[0].onclick!();
  await flush();
  assert.equal(h.confirms, 1);
  assert.equal(findAll(detail(h), 'ssh-form-embedded').length, 1);
  assert.equal(findAll(h.root, 'hcm-list')[0].focused, false);
});
