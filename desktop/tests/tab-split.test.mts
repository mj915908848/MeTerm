import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Run the real tab manager and split tree with no webview or live PTYs.
function fixture() {
  const imports: Record<string, unknown> = {
    './terminal': { TerminalRegistry: { get: (id: string) => ({ title: id, transport: { connected: true } }) } },
  };
  for (const file of ['split-pane', 'tabs']) {
    const source = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8');
    const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
    const api = {};
    new Function('exports', 'require', js)(api, (name: string) => imports[name]);
    imports['./' + file] = api;
  }
  const { TabManager: manager } = imports['./tabs'] as typeof import('../src/tabs');
  const tabs = ['build', 'staging'].map(name => {
    const tab = manager.addPendingTab('ssh', name);
    assert.equal(tab.splitRoot.type, 'leaf');
    tab.splitRoot.sessionId = name;
    tab.status = 'connected';
    return tab;
  });
  manager.activate(tabs[1].id);
  manager.setSessionRelease(() => assert.fail('Layout must not close a session'));
  return { manager, first: tabs[0], second: tabs[1] };
}

test('joining tabs, swapping and extracting preserve the active session and callback routing', () => {
  const { manager, first, second } = fixture();
  const original = first.focusedPaneId;
  assert.ok(manager.joinTabs(first, second, 'horizontal'));
  assert.equal(manager.tabs.length, 1);
  assert.equal(manager.getActiveSessionId(), 'staging');
  assert.equal(manager.locateSession('staging')?.paneNumber, 2);
  manager.updateStatus(first.id, 'build', 'disconnected');
  assert.equal(first.status, 'connected');
  manager.updateTitle(second.id, 'staging', 'staging:logs');
  assert.equal(first.title, 'staging:logs');
  manager.swapPanes(first.id, original, first.focusedPaneId);
  assert.equal(manager.getActiveSessionId(), 'staging');
  assert.equal(first.focusedPaneId, original);
  const extracted = manager.extractPaneToNewTab(first.id, original);
  assert.equal(manager.activeTabId, extracted);
  assert.equal(manager.tabs.length, 2);
  assert.equal(manager.getActiveSessionId(), 'staging');
  manager.updateStatus(second.id, 'staging', 'disconnected');
  assert.equal(manager.getActiveTab()?.status, 'disconnected');
  assert.equal(first.status, 'connected');
  assert.equal(manager.locateSession('build')?.tab, first);
});

test('reject stale, pending and nested joins without losing tabs', () => {
  const { manager, first, second } = fixture();
  second.status = 'connecting';
  assert.equal(manager.joinTabs(first, second, 'vertical'), false);
  second.status = 'connected';
  assert.equal(manager.joinTabs(first, first, 'vertical'), false);
  assert.equal(manager.joinTabs(first, { ...second }, 'vertical'), false);
  assert.equal(manager.tabs.length, 2);
  assert.ok(manager.joinTabs(first, second, 'vertical'));
  manager.insertTab(second);
  assert.equal(manager.joinTabs(first, second, 'vertical'), false);
  assert.equal(manager.tabs.length, 2);
});
