import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { watchOnlineRetry } from '../src/ssh-online-retry.ts';

const js = ts.transpile(readFileSync(new URL('../src/overlays.ts', import.meta.url), 'utf8'),
  { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });

class Element {
  className = ''; style = {}; dataset = {}; hidden = false;
  classList = { add() {}, remove() {} };
  children: Element[] = [];
  parentElement?: Element;
  onclick?: () => void;
  appendChild(el: Element) { el.parentElement = this; this.children.push(el); }
  insertBefore(el: Element) { this.appendChild(el); }
  remove() { this.parentElement = undefined; }
  click() { return this.onclick?.(); }
  querySelector(selector: string) {
    if (selector === 'span') return {};
    return this.children.find(el => el.parentElement && selector.startsWith('.' + el.className));
  }
}

function setup(t, platform = 'mac', jump = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const window = Object.assign(new EventTarget(), { navigator: { onLine: false } });
  const document = Object.assign(new EventTarget(), {
    visibilityState: 'visible', body: new Element(), createElement: () => new Element(), querySelector: () => null,
  });
  const mt = { container: new Element() };
  const attempts: string[] = [], attached: string[] = [], released: string[] = [];
  let dispose;
  const deps = {
    './app-state': {
      isMacPlatform: platform === 'mac', isWindowsPlatform: platform === 'windows',
      sshConfigMap: new Map([['a', {host: 'example', username:'tester'}]]),
      jumpServerConfigMap: jump ? new Map([['a', {}]]) : new Map(),
    },
    './ssh-online-retry': { watchOnlineRetry },
    './terminal-session-lifecycle': { onTerminalSessionDisposed: fn => { dispose = fn; } },
    './terminal': { TerminalRegistry: { get: () => mt } },
    './tabs': { TabManager: { findTabBySessionId: () => ({id:'tab'}), getActiveSessionId: () => null } },
    './drawer': { DrawerManager: {notifyDisconnect() {}} },
    './i18n': { t: key => key },
    './ssh-saved-session': { createSSHSessionForConfig: async config => { attempts.push(config.host); return 'new'; } },
    './session-manager': {
      attachRemoteSession: (_tab, _old, id) => { attached.push(id); return false; },
      releaseSession: id => released.push(id),
    },
  };
  const api: any = {};
  new Function('exports','require','document','window',js)(api, key => deps[key], document, window);
  api.showReconnectOverlay('a', 'tab');
  const overlay = mt.container.children[0];
  return {
    attempts, attached, released, dispose: () => dispose('a'), remove: () => api.removeReconnectOverlay('a'),
    manual: overlay.children.find(el => el.className === 'ssh-reconnect-btn')!,
    wait: overlay.children.find(el => el.className.includes('ssh-online-retry')),
    network(on: boolean) {
      window.navigator.onLine = on;
      window.dispatchEvent(new Event(on ? 'online' : 'offline'));
    },
    visible(show: boolean) {
      document.visibilityState = show ? 'visible' : 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
    },
    tick: (ms = 2000) => t.mock.timers.tick(ms),
  };
}

test('one opt-in attempt after stable connectivity and a visible window', async t => {
  const w = setup(t);
  w.network(true);
  w.tick();
  assert.equal(w.wait!.hidden, true);
  assert.deepEqual(w.attempts, []);
  w.network(false);
  w.wait!.click();
  w.network(true);
  w.tick(1900);
  w.network(false);
  w.tick();
  w.visible(false);
  w.network(true);
  w.tick();
  w.visible(true);
  w.tick(1999);
  assert.deepEqual(w.attempts, []);
  w.tick(1);
  await Promise.resolve();
  w.network(false);
  w.network(true);
  w.tick();
  assert.deepEqual(w.attempts, ['example']);
  assert.deepEqual(w.attached, ['new']);
});

test('cancel and terminal disposal both disarm a pending retry', t => {
  const w = setup(t, 'windows');
  w.wait!.click();
  w.network(true);
  w.wait!.click();
  w.tick();
  w.network(false);
  w.wait!.click();
  w.network(true);
  w.dispose();
  w.tick();
  assert.deepEqual(w.attempts, []);
});

test('manual login consumes the request and wake recovery wins an in-flight race', async t => {
  const w = setup(t);
  w.wait!.click();
  w.network(true);
  const login = w.manual.click();
  w.remove();
  await login;
  w.tick();
  assert.deepEqual(w.attempts, ['example']);
  assert.deepEqual(w.attached, []);
  assert.deepEqual(w.released, ['new']);
});

test('JumpServer and unsupported platforms do not offer an online login', t => {
  assert.equal(setup(t, 'mac', true).wait, undefined);
  t.mock.timers.reset();
  assert.equal(setup(t, 'other').wait, undefined);
});
