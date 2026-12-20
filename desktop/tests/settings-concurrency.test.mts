import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as fields from '../src/settings-storage.ts';
import * as secrets from '../src/settings-secrets.ts';

const source = ts.transpileModule(readFileSync(new URL('../src/themes.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS },
}).outputText;
function openWindow() {
  const api = {};
  new Function('exports', 'require', source)(api, (name: string) => {
    if (name === './settings-storage.ts') return fields;
    if (name === './settings-secrets') return secrets;
    if (name === './ai-permission-rules') return { isLegacyAutoAddedRuleSet: () => false };
    throw new Error(name);
  });
  return api as typeof import('../src/themes');
}

function sharedStorage() {
  const values = new Map<string, string>();
  const store = {
    beforeWrite: undefined as undefined | (() => void),
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem(key: string, value: string) {
      const hook = store.beforeWrite;
      store.beforeWrite = undefined;
      hook?.();
      values.set(key, value);
    },
    values,
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store });
  return store;
}

test('another window commits between read and write, including a conflicting field', () => {
  const store = sharedStorage();
  const a = openWindow(), b = openWindow();
  a.updateSettings({ sidebarWidth: 300 });
  a.loadSettings(); // finish legacy migrations before interleaving
  store.beforeWrite = () => { b.updateSettings({ fontSize: 18, opacity: 86 }); };
  a.updateSettings({ opacity: 73 });
  for (const client of [a, b, openWindow()]) {
    const s = client.loadSettings();
    assert.equal(s.fontSize, 18);
    assert.equal(s.opacity, 73);
    assert.equal(s.sidebarWidth, 300);
  }
  store.beforeWrite = () => { throw new Error('quota'); };
  assert.throws(() => b.updateSettings({ opacity: 45 }), /quota/);
  assert.equal(openWindow().loadSettings().opacity, 73);
});

test('legacy values, optional field removal and credential redaction survive reopening', () => {
  const store = sharedStorage();
  store.values.set('meterm-settings', JSON.stringify({ enableBoldFont: true, aiPermissionMode: 'plan' }));
  const a = openWindow();
  a.updateSettings({ aiPermissionMode: undefined, aiProviders: [{ ...a.loadSettings().aiProviders[0],
    baseUrl: 'https://example.test', apiKey: 'secret-a' }], searxngPassword: 'secret-b' });
  const s = openWindow().loadSettings();
  assert.equal(s.fontWeight, 700);
  assert.equal(s.aiPermissionMode, undefined);
  assert.equal(s.aiProviders[0].baseUrl, 'https://example.test');
  assert.doesNotMatch([...store.values.values()].join(''), /secret-a|secret-b/);
});

test('provider metadata is fresh on restart without duplicating pending legacy credentials', async () => {
  const store = sharedStorage();
  const provider = openWindow().loadSettings().aiProviders[0];
  const requests: any[] = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { __TAURI_INTERNALS__: { invoke: async (_name: string, { request }: any) => {
      requests.push(request);
      return { providerIds: [], hasSearxngPassword: false };
    } } },
  });
  store.values.set('meterm-settings', JSON.stringify({
    aiProviders: [{ ...provider, apiKey: 'legacy-only' }],
  }));
  openWindow().updateSettings({ aiProviders: [{ ...provider, baseUrl: 'https://new.test' }] });
  assert.equal([...store.values.values()].join('').split('legacy-only').length, 2);
  await secrets.initializeSettingsSecrets('settings');
  assert.equal(requests[0].providers[0].baseUrl, provider.baseUrl);
  assert.equal(requests[0].providers[0].replacement, 'legacy-only');
  assert.doesNotMatch([...store.values.values()].join(''), /legacy-only/);
  await secrets.initializeSettingsSecrets('settings');
  assert.equal(requests[1].providers[0].baseUrl, 'https://new.test');
  assert.equal(requests[1].providers[0].replacement, undefined);
});

test('failed legacy migration cannot retry credentials against an edited endpoint', async () => {
  const store = sharedStorage();
  const api = openWindow();
  const provider = api.loadSettings().aiProviders[0];
  store.values.set('meterm-settings', JSON.stringify({
    aiProviders: [{ ...provider, apiKey: 'bound-to-old-host' }],
  }));
  let calls = 0;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { __TAURI_INTERNALS__: { invoke: async () => {
      calls++;
      if (calls === 1) throw new Error('simulated migration failure');
      return { providerIds: [], hasSearxngPassword: false };
    } } },
  });
  await secrets.initializeSettingsSecrets('settings');
  api.updateSettings({ aiProviders: [{ ...provider, baseUrl: 'https://new.test' }],
    searxngUrl: 'https://search.test', searxngPassword: 'explicit-new-password' });
  await assert.rejects(secrets.flushSettingsSecrets(), /endpoint/);
  assert.equal(calls, 1);
  assert.match(store.values.get('meterm-settings')!, /bound-to-old-host/);
  assert.doesNotMatch([...store.values.values()].join(''), /explicit-new-password/);
});
