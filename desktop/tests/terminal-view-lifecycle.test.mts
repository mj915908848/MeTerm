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
  const document = {
    body: { appendChild() {} },
    createElement: () => ({ querySelector: () => null, remove() {} }),
  };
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
  return { registry: load('terminal').TerminalRegistry, events };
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
