import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as catalog from '../src/settings-catalog.ts';

function boot() {
  const settings = { language: 'en', commandSnippets: [
    { name: 'Docker', id: 'a', command: 'private text\nsecond line', run: true },
  ] };
  const state = { isHomeView: false, settings, session: 'one', broadcastInput: false };
  const sent: unknown[] = [], opened: unknown[] = [], restored: unknown[] = [];
  const terminal = { ended: false };
  let approve = async (_message: string) => false;
  const deps: Record<string, unknown> = {
    './settings-catalog': catalog,
    './app-state': state,
    './tabs': { TabManager: { getActiveSessionId: () => state.session, getActiveTab: () => state } },
    './drawer': { DrawerManager: { has: () => false } },
    './terminal': { TerminalRegistry: { get: () => terminal, typeIntoSession: (...args: unknown[]) => sent.push(args) } },
    './workspaces': { workspacePrefix: 'ws:' },
    './workspace-model': { decodeWorkspace: JSON.parse },
    './workspace-sessions': { restoreWorkspace: (...args: unknown[]) => restored.push(args) },
    './view-manager': { openSettings: (...args: unknown[]) => opened.push(args) },
    '@tauri-apps/plugin-dialog': { confirm: (message: string) => approve(message) },
  };
  const source = readFileSync(new URL('../src/global-search.ts', import.meta.url), 'utf8');
  const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const mod: any = {};
  const storage = { 'ws:production': '{"name":"production"}', getItem(key: string) { return this[key]; } };
  new Function('exports', 'require', 'localStorage', js)(mod, (key: string) => deps[key] ?? {}, storage);
  const find = (q: string) => mod.filterCommands(mod.searchCommands(), q, false);
  return { state, sent, opened, restored, find, confirm: (fn: typeof approve) => { approve = fn; } };
}

test('global search matches bilingual catalog aliases and restores a workspace without directory commands', async () => {
  const h = boot();
  h.state.isHomeView = true;
  await h.find('字号')[0].run();
  await h.find('context')[0].run();
  assert.deepEqual(h.opened, [[undefined, 'fontSize'], [undefined, 'aiHistoryBudgetTokens']]);
  assert.equal(h.find('docker').length, 0);
  await h.find('prod')[0].run();
  assert.deepEqual(h.restored, [[{ name: 'production' }, false]]);
  assert.match(h.find('')[0].label, /production/);
});

test('search excludes snippet bodies and confirms full text before sending to the same pane', async () => {
  const h = boot();
  assert.equal(h.find('private').length, 0);
  const cmd = h.find('docker')[0];
  await cmd.run();
  assert.equal(h.sent.length, 0);
  h.confirm(async message => { assert.match(message, /private text\nsecond line/); return true; });
  await cmd.run();
  assert.deepEqual(h.sent, [['one', 'private text\nsecond line', true]]);
});

test('a changed pane or broadcast scope invalidates command approval', async () => {
  for (const patch of [{ session: 'two' }, { broadcastInput: true }]) {
    const h = boot();
    h.confirm(async () => { Object.assign(h.state, patch); return true; });
    await h.find('docker')[0].run();
    assert.equal(h.sent.length, 0);
  }
});

test('settings search waits for a new window and sends no user input through the native URL', async () => {
  const source = readFileSync(new URL('../src/view-manager.ts', import.meta.url), 'utf8');
  const start = source.indexOf('export async function openSettings(');
  const fn = source.slice(start, source.indexOf('\n}', start) + 2);
  const js = ts.transpile(fn, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const mod: any = {};
  const sent: any[] = [];
  const urls: string[] = [];
  let ready: () => void;
  let existing: any = null;
  const events = {
    listen: async (_event: string, handler: () => void) => { ready = handler; return () => {}; },
    emitTo: (...args: any[]) => sent.push(args),
  };
  new Function('exports', 'require', 'WebviewWindow', 'createUtilityWindow', 't', js)(
    mod, () => events, { getByLabel: async () => existing },
    async ({ url }: any) => { urls.push(url); }, (key: string) => key,
  );
  await mod.openSettings(undefined, '字体 & theme');
  assert.deepEqual(urls, ['?window=settings']);
  assert.equal(sent.length, 0);
  ready!();
  assert.deepEqual(sent[0], ['settings', 'settings-navigate', { query: '字体 & theme' }]);
  existing = { show() {}, setFocus() {}, emitTo: events.emitTo };
  await mod.openSettings('terminal', 'snippet');
  assert.equal(urls.length, 1);
  assert.deepEqual(sent[1], ['settings', 'settings-navigate', { tab: 'terminal', query: 'snippet' }]);
});
