import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as lifecycle from '../src/terminal-session-lifecycle.ts';

function harness() {
  const events: string[] = [];
  class Terminal {
    unicode = {};
    loadAddon() {}
    open() { events.push('open'); }
    focus() {}
    onData() {}
    onTitleChange() {}
    dispose() { events.push('dispose'); }
  }
  const document = Object.assign(new EventTarget(), {
    body: { appendChild() {} },
    createElement: () => ({ querySelector: () => null, remove() {} }),
  });
  const deps: Record<string, unknown> = {
    '@xterm/xterm': { Terminal },
    '@xterm/addon-fit': { FitAddon: class { fit() {} } },
    './terminal-paint': { watchCanvasSize: () => ({ disconnect: () => events.push('release canvas') }) },
    './terminal-resize': { scheduleResize: () => events.push('resize') },
    './terminal-settings': { terminalBehaviorOptions: () => ({}), registerOscColorHandlers() {} },
    './terminal-thumbnail': { createThumbnailTerminal: () => null },
    './terminal-patches': {
      patchCanvasTextRendering() {}, patchCanvasBgOpacity() {}, patchCanvasSharpness() {}, patchOverlayScrollbar() {},
    },
    './terminal-session-lifecycle': lifecycle,
    './terminal-websocket': { connectTerminal: (mt: { id: string }) => events.push('connect ' + mt.id) },
    './terminal-file-link': { registerFileLinkProvider: () => events.push('links'), clearSSHDirProbe() {} },
    './terminal-render-recovery': { loadTerminalWebgl() {}, releaseTerminalWebgl() {} },
    './terminal-thumbnail-feed': { discardThumbnailFeed() {} },
    './terminal-ime': { setupPasteListener() {}, applyWKWebViewIMEFix() {}, setupKeyHandler() {} },
    './terminal-click-move': { setupClickToMoveCursor(mt: any) {
      mt.disposeClickFocus = () => events.push('release focus');
    } },
    './viewer-mirror': { clearMirror() {} },
    './i18n': { t: () => 'Terminal' },
  };
  class ResizeObserver {
    notify: () => void;
    constructor(notify: () => void) { this.notify = notify; }
    observe() {}
    disconnect() {}
  }
  function load(name: string) {
    const source = readFileSync(new URL('../src/' + name + '.ts', import.meta.url), 'utf8');
    const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
    const api: any = {};
    new Function('exports', 'require', 'document', 'setInterval', 'ResizeObserver', js)(
      api, (id: string) => deps[id] ?? {}, document, () => {}, ResizeObserver);
    return api;
  }
  deps['./terminal-view'] = load('terminal-view');
  const terminal = load('terminal');
  deps['./terminal'] = terminal;
  deps['./icons'] = { icon: (name: string) => name };
  deps['./i18n'] = { t: () => 'Terminal', getLanguage: () => 'zh' };
  return { registry: terminal.TerminalRegistry, events, load };
}

test('transferred sessions wait for mount, then open and connect only once', () => {
  const { registry, events } = harness();
  const mt = registry.attachFromTransfer('ssh', 'owner', () => {}, () => {});
  const observer = mt.observer;
  observer.notify();
  registry.reconnectAll();
  assert.deepEqual(events, []);
  assert.equal(mt.viewReady, false);
  assert.equal(mt.clientId, 'owner');
  registry.openAndConnect('ssh', 123, 'token');
  registry.openAndConnect('ssh', 123, 'token');
  assert.equal(mt.viewReady, true);
  observer.notify();
  registry.detach('ssh');
  observer.notify();
  assert.equal(mt.graceTimer, null);
  assert.deepEqual(events, ['open', 'links', 'connect ssh', 'resize', 'release canvas', 'release focus', 'dispose']);
});

test('fresh sessions have isolated state and release window listeners on close', () => {
  const { registry, events } = harness();
  const first = registry.create('one', 123, '', () => {}, () => {});
  const second = registry.create('two', -1, '', () => {}, () => {});
  assert.notEqual(first.shellState, second.shellState);
  assert.notEqual(first._oscMarkerResolvers, second._oscMarkerResolvers);
  registry.destroy('one');
  registry.destroy('two');
  assert.deepEqual(events, ['open', 'links', 'connect one', 'open', 'links',
    'release canvas', 'release focus', 'dispose', 'release canvas', 'release focus', 'dispose']);
});

test('late unsubscribe cannot remove a reused callback from another session', () => {
  const groups = new Map<string, Set<() => void>>();
  const cb = () => {};
  const previous = lifecycle.subscribeSession(groups, 'same', cb);
  groups.delete('same');
  const current = lifecycle.subscribeSession(groups, 'same', cb);
  previous();
  assert.ok(groups.get('same')?.has(cb));
  current();
  assert.equal(groups.size, 0);
});

test('an already open AI panel reflects hook injection, loss and recovery for its session', () => {
  const { registry, load } = harness();
  const first = registry.create('one', 123, '', () => {}, () => {});
  const second = registry.create('two', -1, '', () => {}, () => {});
  const badge = { className: '', title: 'Shell hook 未注入', innerHTML: '' };
  let refreshes = 0;
  const panel = { querySelector: (selector: string) => {
    refreshes++;
    return selector === '.ai-empty-ctx-hook' ? badge : null;
  } };
  load('ai-empty-state').bindShellHookBadge((id: string) => id === 'one' ? { chatPanel: panel } : undefined);
  second.shellState.hookInjected = true;
  assert.equal(refreshes, 0);
  first.shellState.hookInjected = true;
  assert.equal(badge.title, 'Shell hook 已生效');
  assert.equal(badge.innerHTML, 'circleCheck');
  first.shellState.hookInjected = true;
  assert.equal(refreshes, 1);
  first.shellState.hookInjected = false;
  assert.equal(badge.title, 'Shell hook 未注入');
  assert.equal(badge.innerHTML, 'circleAlert');
  first.shellState.hookInjected = true;
  assert.equal(badge.className, 'ai-empty-ctx-hook ok');
  registry.destroy('one');
  registry.destroy('two');
});
