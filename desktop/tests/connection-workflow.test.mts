import { withControls } from './ui-fixture.mts';
import * as symbols from '../src/icons.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as identity from '../src/connection-identity.ts';
import * as agentErrors from '../src/ai-agent-errors.ts';
import * as failure from '../src/ssh-failure.ts';
import * as diagnosis from '../src/ai-diagnosis.ts';

const config = { name: 'web', host: 'web.internal', port: 22, username: 'admin', authMethod: 'key' as const, serverConnectionId: 'one' };

class El {
  children: El[] = [];
  open = false;
  style: any = {};
  textContent = '';
  onclick?: () => void;
  isConnected = true;
  set innerHTML(_: string) { this.children = []; }
  appendChild(el: El) { this.children.push(el); return el; }
  append(...els: El[]) { this.children.push(...els); }
  setAttribute() {}
}

function load(name: string, deps: Record<string, any>, document = { createElement: () => new El() } as any, storage?: unknown) {
  const source = readFileSync(new URL('../src/' + name + '.ts', import.meta.url), 'utf8');
  const js = ts.transpile(withControls(source), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const mod: any = {};
  new Function('exports', 'require', 'document', 'MutationObserver', 'localStorage', js)(
    mod, (id: string) => id === './icons' ? symbols : deps[id] ?? {}, document, class { observe() {} disconnect() {} }, storage,
  );
  return mod;
}

test('reuse requires the same saved target, account, port and proxy route', () => {
  assert.ok(identity.sameConnection(config, { ...config, name: 'renamed' }));
  for (const patch of [{ serverConnectionId: 'two' }, { host: 'elsewhere' }, { username: 'root' },
    { port: 23 }, { multiplexSftp: true }, { proxyHost: 'new' }, { proxyType: 'http' }, { proxyUsername: 'user' }]) {
    assert.equal(identity.sameConnection(config, { ...config, ...patch }), false);
  }
  const target = failure.failedTarget({ ...config, password: 'secret', privateKey: 'secret', proxyPassword: 'secret', passphrase: 'secret' });
  assert.doesNotMatch(JSON.stringify(target), /secret/);
  const f = { target, reason: '', details: '' };
  assert.equal(failure.retryConfig(f, [{ ...config, host: 'other' }]), undefined);
  assert.equal(failure.retryConfig(f, [config]), config);
});

test('combined group, user and connection filters share the local search path', () => {
  const mod = load('home-dashboard-left', {
    './app-state': { supportsConnectionWorkflow: true },
    './connection-groups': { loadGroupMap: () => ({ web: 'prod' }), visibleGroupName: (s: string) => s },
  });
  const item = { key: 'web', name: 'web', detail: 'admin@web.internal', raw: config, sessions: [{}] };
  assert.deepEqual(mod.filterConnections([item], 'group:PROD user:admin status:connected web'), [item]);
  assert.deepEqual(mod.filterConnections([item], 'user:root'), []);
  assert.deepEqual(mod.filterConnections([item], 'status:failed'), []);
});

test('web lookup requires a click for the exact query even when no local matches exist', () => {
  const requests: string[] = [];
  const overlay = new El();
  const mod = load('home-dashboard-right', {
    './themes': { loadSettings: () => ({ searxngEnabled: true, searxngUrl: 'https://example.invalid' }) },
    './i18n': { t: (x: string) => x },
    './home-dashboard-left': { collectAllConnections: () => [], filterConnections: () => [] },
    './overlay-scrollbar': { createOverlayScrollbar() {} },
    './home-dashboard-search': { searchSearXNG: (q: string) => { requests.push(q); return new Promise(() => {}); } },
  });
  const web = () => overlay.children[0].children[1].onclick!;
  mod.renderSearchOverlay(overlay, 'private.internal');
  const stale = web();
  mod.renderSearchOverlay(overlay, 'public query');
  stale();
  assert.deepEqual(requests, []);
  web()();
  assert.deepEqual(requests, ['public query']);
  mod.renderSearchOverlay(overlay, '10.0.0.7');
  assert.deepEqual(requests, ['public query']);
});

test('most recently visited live tab wins, ended sessions are excluded', () => {
  let active = 'a', remember: any, lookup: any, attempt: any;
  const tab = { id: 't', sessionId: 'a' };
  const all = [tab, { id: 'second', sessionId: 'b' }, { id: 'ended', sessionId: 'gone' }];
  const terminals = new Map(['a', 'b', 'gone'].map(id => [id, { transport: { connected: true }, ended: id === 'gone' }]));
  const tabs = {
    tabs: all, getActiveSessionId: () => active, subscribe(cb: any) { remember = cb; },
    locateSession: (id: string) => ({ tab: all.find(t => t.sessionId === id) }), activate(id: string) { active = id; },
  };
  const mod = load('connection-navigation', {
    './app-state': { supportsConnectionWorkflow: true, settings: { language: 'en' },
      sshConfigMap: new Map([...terminals.keys()].map(k => [k, config])) },
    './home-dashboard-left': { setSessionLookup(a: any, b: any) { lookup = a; attempt = b; } },
    './tabs': { TabManager: tabs }, './terminal': { TerminalRegistry: { get: (id: string) => terminals.get(id) } },
    './connection-identity': identity, './ssh-failure': failure,
    './view-manager': { activateTab() {} }, './tab-renderer': { renderTabs() {} },
  }, { addEventListener() {} });
  mod.installConnectionNavigation();
  remember(); active = 'b'; remember();
  const live = mod.liveDashboardPanes();
  assert.deepEqual(live.map((p: any) => p.label), ['Tab 1', 'Tab 2']);
  const sessions = lookup(config);
  assert.deepEqual(sessions.map((s: any) => s.id), ['b', 'a']);
  sessions[0].focus();
  assert.equal(active, 'second');
  terminals.get('a')!.ended = true;
  sessions[1].focus();
  live[0].focus();
  assert.equal(mod.liveDashboardPanes().length, 1);
  assert.equal(active, 'second');
  failure.connecting.set(tab as any, config);
  assert.equal(attempt(config).status, 'connecting');
});

test('a failed background tab survives and retry reuses its tab without retaining secrets', async () => {
  const tab = { id: 't', sessionId: 'pending-t', status: 'connecting' };
  let visible = false, created = 0, attachments = 0, activated = 0;
  const hide = { hideAll() {} };
  const mod = load('ssh-handler', {
    './tabs': { TabManager: { tabs: [tab], addPendingTab() { created++; return tab; }, notify() {} } },
    './session-manager': { isVisibleTab: () => visible, attachRemoteSession() { attachments++; return true; } },
    './terminal': { TerminalRegistry: hide }, './drawer': { DrawerManager: hide }, './ai-capsule': { AICapsuleManager: hide },
    './status-bar': { StatusBar: { setConnection() {} } },
    './app-state': { supportsConnectionWorkflow: true, settings: { language: 'en' } },
    './ssh-failure': failure, './ai-diagnosis': diagnosis, './themes': { loadSettings: () => ({}) },
    './view-manager': { activateTab() { activated++; }, setViewMode() {}, hideHomeView() {}, hideGalleryView() {} },
    './session-actions': { ensureMeTermReady: async () => true },
    './server-info-panel': { ServerInfoPanel: { syncToActiveSession() {} } },
    './overlays': { showSSHConnectingPlaceholder() {}, removeSSHConnectingPlaceholder() {} },
    './tab-renderer': { renderTabs() {} }, './ssh': { consumeLastAuthMethodUsed() {}, addConnection() {}, addRecentConnection() {} },
    './ssh-saved-session': { createSSHSessionForConfig: async () => {
      if (!visible) throw new Error('timeout secret-value');
      return 'session';
    } },
  }, { getElementById: () => new El() });
  await mod.handleSSHConnect({ ...config, passphrase: 'secret-value' });
  const failed = failure.failures.get(tab as any)!;
  assert.match(failed.reason, /timed out/);
  assert.doesNotMatch(JSON.stringify(failed), /secret-value/);
  assert.equal(activated, 0);
  visible = true;
  await mod.handleSSHConnect(config, tab);
  assert.equal(created, 1);
  assert.equal(attachments, 1);
  assert.equal(failure.failures.has(tab as any), false);
});

test('AI sends only the approved failure category preview without tools, credentials or addresses', () => {
  const tab: any = { id: 'failed' };
  const panel = new El();
  const raw = 'timeout on admin@web.internal private-error-output';
  failure.failures.set(tab, { target: config, reason: failure.failureReason(raw, true), details: raw });
  const calls: any[] = [];
  const mod = load('ssh-failure-panel', {
    './ai-agent-errors': agentErrors,
    './i18n': { getLanguage: () => 'zh', t: (key: string) => key },
    './ssh-failure': failure, './session-manager': { isVisibleTab: () => true },
    './status-bar': { StatusBar: { setError() {} } }, './themes': { loadSettings: () => ({ aiMaxTokens: 2048 }) },
    './ai-provider': {
      resolveActiveModel: () => ({ entry: {}, model: 'test' }),
      createProvider: () => ({ chat(messages: any, cb: any, _: unknown, tools: unknown) {
        calls.push({ messages, tools });
        if (calls.length === 1) cb.onComplete('分析结果');
        else cb.onError(new Error('HTTP 401: private details'));
      } }),
    },
  });
  assert.equal(mod.renderSSHFailure(tab, panel), true);
  const card = panel.children[0].children[0];
  const [, , , actions, details, diagnosisPanel] = card.children;
  assert.equal(actions.children.length, 2);
  assert.equal(details.children[1].textContent, raw);
  assert.equal(calls.length, 0);
  const [, , preview, send, answer] = diagnosisPanel.children;
  send.onclick!();
  assert.equal(calls.length, 0);
  diagnosisPanel.open = true;
  diagnosisPanel.open = false;
  send.onclick!();
  assert.equal(calls.length, 0);
  diagnosisPanel.open = true;
  send.onclick!();
  assert.deepEqual(calls, [{ messages: [{ role: 'user', content: preview.textContent }], tools: undefined }]);
  assert.match(preview.textContent, /超时/);
  assert.doesNotMatch(JSON.stringify(calls), /web.internal|admin|private-error-output/);
  assert.equal(answer.textContent, '分析结果');
  send.onclick!();
  assert.match(answer.textContent, /模型认证失败/);
  assert.doesNotMatch(answer.textContent, /private details/);
});

test('normal activation switches, Shift forces a new connection and old lists recheck live state', () => {
  const opened: string[] = [];
  const mod = load('home-dashboard-left', {
    './ssh': { getSSHConnectHandler: () => () => opened.push('new') },
  });
  const item = { type: 'ssh', raw: config };
  let live = true;
  mod.setSessionLookup(() => live ? [{ focus: () => opened.push('switch') }] : [], () => undefined);
  mod.handleConnectionClick(item);
  mod.handleConnectionClick(item, true);
  live = false;
  mod.handleConnectionClick(item);
  assert.deepEqual(opened, ['switch', 'new', 'new']);
});

test('local network errors never suggest changing SSH credentials', () => {
  assert.match(failure.failureReason('Error: ssh_network_unreachable', true), /无法到达主机/);
  assert.match(failure.failureReason('TCP connect host:22: Permission denied', false), /Network access denied/);
  assert.match(failure.failureReason('ssh_channel_failed', true), /会话限制/);
});

test('password retries persist only the authenticated attempt and never prompt for transport errors', async () => {
  const tabs: any[] = [];
  const events: string[] = [];
  const passwords = ['wrong', 'valid'];
  const hide = { hideAll() {} };
  let error = 'Error: ssh_auth_failed';
  const mod = load('ssh-handler', {
    './tabs': { TabManager: { tabs, addPendingTab() {
      const tab = { id: 't', sessionId: 'pending-t' };
      tabs.push(tab); return tab;
    }, closeTab() { tabs.pop(); }, notify() {} } },
    './session-manager': { isVisibleTab: () => true, attachRemoteSession() { events.push('attached'); return true; } },
    './terminal': { TerminalRegistry: hide }, './drawer': { DrawerManager: hide }, './ai-capsule': { AICapsuleManager: hide },
    './status-bar': { StatusBar: { setConnection() {} } },
    './app-state': { supportsConnectionWorkflow: true, settings: { language: 'en' } },
    './ssh-failure': failure, './ai-diagnosis': diagnosis, './themes': { loadSettings: () => ({}) },
    './view-manager': { activateTab() {}, setViewMode() {}, hideHomeView() {}, hideGalleryView() {} },
    './session-actions': { ensureMeTermReady: async () => true },
    './server-info-panel': { ServerInfoPanel: { syncToActiveSession() {} } },
    './overlays': { showSSHConnectingPlaceholder() {}, removeSSHConnectingPlaceholder() {} },
    './tab-renderer': { renderTabs() {} },
    './ssh': { consumeLastAuthMethodUsed() {}, addRecentConnection() {},
      showAuthFailedDialog() { events.push('prompt'); return passwords.shift() ?? null; },
      updateSavedPassword() { events.push('premature write'); },
      addConnection(c: any) { events.push('save ' + c.serverConnectionId + ' ' + c.password); } },
    './ssh-saved-session': { createSSHSessionForConfig(c: any) {
      events.push('connect ' + (c.password ?? 'saved'));
      if (c.password === 'valid') return 'session';
      throw c.password ? 'SSH failed: authentication failed' : error;
    } },
  }, { getElementById: () => new El() });
  const connect = () => mod.handleSSHConnect({ ...config, authMethod: 'password' });
  await connect();
  assert.deepEqual(events, ['connect saved', 'prompt', 'connect wrong', 'prompt', 'connect valid', 'attached', 'save one valid']);
  events.length = 0;
  await connect();
  assert.deepEqual(events, ['connect saved', 'prompt']); // cancelled
  for (error of ['SSH failed: tcp connect permission denied', 'proxy authentication failed', 'ssh_network_unreachable', 'authentication timeout']) {
    events.length = 0;
    await connect();
    assert.deepEqual(events, ['connect saved']);
  }
});

test('macOS LAN guidance stays local and never labels an authentication error as a permission issue', t => {
  t.mock.getter(navigator, 'userAgent', () => 'Macintosh; Intel Mac OS X');
  const raw = 'Error: ssh_network_unreachable';
  const reason = failure.failureReason(raw, true);
  const recoveryHint = failure.networkRecoveryHint(raw, true);
  assert.match(recoveryHint, /本地网络.*MeTerm Dev.*其他会话结束后/);
  assert.match(failure.failureMessage('ssh_network_denied', false), /Local Network/);
  assert.equal(failure.networkRecoveryHint('Permission denied (publickey)', true), '');
  const tab: any = { id: 'lost' };
  failure.failures.set(tab, { target: config, reason, recoveryHint, details: raw });
  const panel = new El();
  const mod = load('ssh-failure-panel', {
    './i18n': { getLanguage: () => 'zh', t: (key: string) => key },
    './ssh-failure': failure,
    './status-bar': { StatusBar: { setError: text => assert.equal(text, '无法到达主机。') } },
  });
  mod.renderSSHFailure(tab, panel);
  const card = panel.children[0].children[0];
  assert.equal(card.children[3].textContent, recoveryHint);
  const preview = card.children[6].children[2].textContent;
  assert.ok(preview.includes(reason));
  assert.doesNotMatch(preview, /MeTerm Dev|本地网络/);
});

test('Windows network failures keep platform-specific guidance', t => {
  t.mock.getter(navigator, 'userAgent', () => 'Windows NT 10.0');
  const message = failure.failureMessage('ssh_network_unreachable', false);
  assert.match(message, /firewall/);
  assert.doesNotMatch(message, /MeTerm Dev|Local Network/);
});

test('failure and reconnect labels disambiguate IPv6 addresses and ports', () => {
  for (const host of ['2001:db8::1', '[2001:db8::1]']) {
    assert.equal(failure.sshEndpoint({ ...config, host, port: 2222 }), 'admin@[2001:db8::1]:2222');
  }
  assert.equal(failure.sshEndpoint(config), 'admin@web.internal:22');
});

test('SSH save rejection, cancellation and retries are independent of login and tab lifetime', async () => {
  const tabs: any[] = [];
  const events: string[] = [];
  const alerts: any[] = [];
  const hide = { hideAll() {} };
  let session = Promise.withResolvers<string>();
  let save = Promise.withResolvers<void>();
  let recentFails = false;
  const mod = load('ssh-handler', {
    './tabs': { TabManager: { tabs, addPendingTab() {
      const tab = { id: 't', sessionId: 'pending-t' };
      tabs.push(tab); return tab;
    }, notify() {} } },
    './session-manager': { isVisibleTab: () => true,
      attachRemoteSession() { events.push('attach'); tabs[0].sessionId = 'remote'; return true; },
      releaseSession(id: string) { events.push('release ' + id); } },
    './terminal': { TerminalRegistry: hide }, './drawer': { DrawerManager: hide }, './ai-capsule': { AICapsuleManager: hide },
    './status-bar': { StatusBar: { setConnection() {} } },
    './app-state': { supportsConnectionWorkflow: true, settings: { language: 'en' } },
    './ssh-failure': failure, './themes': { loadSettings: () => ({}) },
    './view-manager': { activateTab() { events.push('active'); }, setViewMode() {}, hideHomeView() {}, hideGalleryView() {} },
    './session-actions': { ensureMeTermReady: async () => true },
    './server-info-panel': { ServerInfoPanel: { syncToActiveSession() {} } },
    './overlays': { showSSHConnectingPlaceholder() {}, removeSSHConnectingPlaceholder() {} },
    './tab-renderer': { renderTabs() {} }, './notify': { showToast: (toast: any) => alerts.push(toast) },
    './i18n': { t: (key: string) => key },
    './ssh': { consumeLastAuthMethodUsed() {}, sshSaveFailureKey: load('ssh', {}).sshSaveFailureKey, addRecentConnection() {
      events.push('recent'); if (recentFails) throw Error('private');
    }, addConnection() { events.push('save'); return save.promise; } },
    './ssh-saved-session': { createSSHSessionForConfig() { events.push('login'); return session.promise; } },
  });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const first = mod.handleSSHConnect(config);
  await flush();
  tabs.pop();
  session.resolve('late');
  await first;
  assert.deepEqual(events, ['login', 'release late']);
  events.length = 0;
  session = Promise.withResolvers<string>();
  session.resolve('remote');
  const pending = mod.handleSSHConnect(config);
  await flush();
  assert.ok(events.includes('active'));
  assert.ok(events.includes('recent'));
  save.reject(Error('credential_denied private'));
  await pending;
  await flush();
  assert.match(alerts[0].body, /Credential/);
  assert.doesNotMatch(JSON.stringify(alerts), /private/);
  save = Promise.withResolvers<void>();
  assert.equal(events.filter(e => e === 'login').length, 1);
  tabs.pop();
  const retry = mod.handleSSHConnect(config);
  save.resolve();
  await retry;
  await flush();
  assert.equal(events.filter(e => e === 'login').length, 2);
  assert.equal(events.filter(e => e === 'save').length, 2);
  tabs.pop();
  alerts.length = 0;
  recentFails = true;
  save = Promise.withResolvers<void>();
  const closing = mod.handleSSHConnect(config);
  await flush();
  assert.match(alerts[0].body, /Recent/);
  tabs.pop();
  save.reject(Error('cancelled'));
  await closing;
  await flush();
  assert.equal(alerts.length, 1);
  assert.equal(events.filter(e => e === 'attach').length, 3);
});

test('SSH reports the exact save stage when known and keeps raw native errors out of notifications', async () => {
  let reject = true;
  let writes = 0;
  const api = load('ssh', {
    './connection-sync': {
      async syncUpsert() { if (reject) throw Error('identity confirmation was rejected'); },
      existingConnectionId: () => 'one',
    },
  }, undefined, {
    getItem() { return null; },
    setItem() { writes++; throw Error('private profile details'); },
  });
  await assert.rejects(api.addConnection(config), err => api.sshSaveFailureKey(err) === 'sshCredentialSaveFailed');
  assert.equal(writes, 0);
  reject = false;
  await assert.rejects(api.addConnection(config), err => api.sshSaveFailureKey(err) === 'sshProfileSaveFailed');
  assert.equal(writes, 1);
  assert.equal(api.sshSaveFailureKey('cancelled by user'), 'sshSaveCancelled');
  assert.equal(api.sshSaveFailureKey('opaque private details'), 'sshSaveUnconfirmed');
});
