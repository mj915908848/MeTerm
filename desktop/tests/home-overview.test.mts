import { withControls } from './ui-fixture.mts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const js = ts.transpile(withControls(readFileSync(new URL('../src/home-overview.ts', import.meta.url), 'utf8')),
  { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });

class NodeStub {
  children: any[] = [];
  isConnected = true;
  classList = { add() {} };
  get childElementCount() { return this.children.length; }
  append(...nodes: any[]) { this.children.push(...nodes); }
  appendChild(node: any) { this.append(node); }
  replaceChildren(...nodes: any[]) { this.children = nodes; }
}

function boot() {
  const calls: unknown[] = [];
  const data: Record<string, string> = {};
  Object.defineProperties(data, {
    getItem: { value: (k: string) => data[k] ?? null },
    setItem: { value: (k: string, v: string) => { data[k] = v; } },
    removeItem: { value: (k: string) => { delete data[k]; } },
  });
  const deps: Record<string, unknown> = {
    './app-state': { settings: { language: 'zh' }, supportsConnectionWorkflow: true },
    './connection-navigation': { liveDashboardPanes: () => [{ name: 'a', label: 'Tab 2', focus: () => calls.push('focus') }] },
    './home-dashboard-left': { collectAllConnections: () => [{}, {}], renderStartLists() {} },
    './i18n': { t: (key: string) => key },
  };
  const api: any = {};
  new Function('exports', 'require', 'document', 'localStorage', js)(
    api, (id: string) => deps[id], { createElement: () => new NodeStub() }, data,
  );
  const mount = () => {
    const root = new NodeStub();
    const refresh = api.createOverview(root);
    refresh();
    const [stats, live, favorites] = root.children;
    return { stats, live, favorites, refresh };
  };
  return { mount, calls, data };
}

test('overview counts connections and focuses live sessions', async () => {
  const { mount, calls } = boot();
  const { stats, live } = mount();
  assert.deepEqual(stats.children.map((node: any) => node.children[0].textContent), ['2', '1']);
  live.children[1].children[0].onclick();
  assert.deepEqual(calls, ['focus']);
});

test('module collapse persists independently across refresh and remount', () => {
  const { mount } = boot();
  const { favorites, refresh } = mount();
  favorites.open = false;
  favorites.ontoggle();
  refresh();
  assert.equal(favorites.open, false);
  const next = mount();
  assert.equal(next.favorites.open, false);
  assert.equal(next.live.open, true);
  next.favorites.open = true;
  next.favorites.ontoggle();
  assert.equal(mount().favorites.open, true);
});
