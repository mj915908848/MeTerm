import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as model from '../src/workspace-model.ts';

const source = readFileSync(new URL('../src/workspace-sessions.ts', import.meta.url), 'utf8');
const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
const hosts = ['A', 'B', 'C'].map(name => ({ name, host: name, username: 'dev', port: 22 }));

function boot(failures: Record<string, number>, answers: boolean[], mac = true) {
  const attempts: string[] = [], released: string[] = [], activated: string[] = [];
  const dialogs: { details: string; label: string }[] = [];
  let sequence = 0;
  const tabs: any[] = [];
  const manager = {
    tabs, activeTabId: '',
    mountWorkspaceTab(tab, attach) {
      function visit(node) {
        if (node.type === 'leaf') attach(node);
        else node.children.forEach(visit);
      }
      visit(tab.splitRoot);
      tabs.push(tab);
    },
    activate(id) { this.activeTabId = id; activated.push(id); },
    getActiveSessionId() { return this.activeTabId; },
  };
  const deps = {
    './workspace-model': model,
    './app-state': { isMacPlatform: mac, isWindowsPlatform: !mac, settings: {} },
    './ssh': { loadSavedConnections: () => hosts },
    './ssh-saved-session': {
      createSSHSessionForConfig: async ({name}) => {
        attempts.push(name);
        if (failures[name] > 0) { failures[name]--; throw new Error(name + ' offline'); }
        return name + '-' + attempts.length;
      },
    },
    './tabs': { TabManager: manager },
    './session-actions': { ensureMeTermReady: async () => true },
    './session-manager': { releaseSession: id => released.push(id), createRemoteTerminal() {} },
    './split-pane': { generatePaneId: () => String(++sequence) },
    './notify': { showToast() {} },
    './i18n': { t: key => key, tf: (_, vars) => 'Retry ' + vars.count },
    './status-bar': { StatusBar: { setConnection() {} } },
    './view-manager': { activateTab() {}, connectionLabelFor: id => id },
    '@tauri-apps/plugin-dialog': {
      confirm: async (details, options) => {
        dialogs.push({ details, label: options.okLabel });
        return answers.shift() ?? false;
      },
    },
  };
  const api: any = {};
  new Function('exports', 'require', js)(api, name => deps[name]);
  return { restore: api.restoreWorkspace, attempts, released, dialogs, tabs, activated };
}

test('each retry keeps original numbers, excludes successes and recovers saved focus', async () => {
  const h = boot({ B: 1, C: 2 }, [true, true]);
  const ws = model.workspaceFromHosts('work', hosts, 'tabs')!;
  ws.active = 2;
  await h.restore(ws, false);
  assert.deepEqual(h.attempts, ['A','B','C','B','C','C']);
  assert.deepEqual(h.dialogs.map(d => d.label), ['Retry 2', 'Retry 1']);
  assert.match(h.dialogs[1].details, /^#3 .*C offline$/);
  assert.equal(h.tabs.length, 3);
  assert.deepEqual(h.activated, [h.tabs[0].id, h.tabs[2].id]);
  assert.equal(ws.tabs.length, 3);
});

test('split tab releases partial sessions and retries together on Windows', async () => {
  const h = boot({ B: 1 }, [true], false);
  await h.restore(model.workspaceFromHosts('work', hosts, 'pairs'), false);
  assert.deepEqual(h.released, ['A-1']);
  assert.deepEqual(h.attempts, ['A','B','C','A','B']);
  assert.equal(h.tabs.length, 2);
  assert.equal(h.tabs[1].paneNumbers.size, 2);
});

test('closing the dialog stops retries and releases the restore guard', async () => {
  const h = boot({ B: 1 }, [false]);
  const ws = model.workspaceFromHosts('work', hosts, 'tabs');
  await Promise.all([h.restore(ws, false), h.restore(ws, false)]);
  assert.deepEqual(h.attempts, ['A','B','C']);
  assert.equal(h.tabs.length, 2);
  await h.restore(model.workspaceFromHosts('next', hosts.slice(1, 2), 'tabs'), false);
  assert.deepEqual(h.attempts, ['A','B','C','B']);
});
