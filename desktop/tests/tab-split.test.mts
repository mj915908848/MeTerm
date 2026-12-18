import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as splitTree from '../src/split-tree.ts';

// Run the real tab manager and split tree with no webview or live PTYs.
function fixture() {
  const window = new EventTarget();
  const classes = () => {
    const names = new Set<string>();
    return { add: names.add.bind(names), remove: names.delete.bind(names), contains: names.has.bind(names) };
  };
  const document = Object.assign(new EventTarget(), { body: { classList: classes() } });
  let fits = 0;
  const imports: Record<string, unknown> = {
    './split-tree': splitTree,
    './terminal': { TerminalRegistry: { resizeAll: () => fits++, get: (id: string) => ({ title: id, transport: { connected: true } }) } },
  };
  for (const file of ['split-pane', 'tabs']) {
    const source = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8');
    const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
    const api = {};
    new Function('exports', 'require', 'window', 'document', js)(api, (name: string) => imports[name], window, document);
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
  const { SplitPaneManager } = imports['./split-pane'] as typeof import('../src/split-pane');
  return { manager, first: tabs[0], second: tabs[1], window, document, classes, SplitPaneManager, fits: () => fits };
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

for (const finish of ['blur', 'mouseup']) {
  test(`split drag on ${finish} releases terminal resize and commits the last ratio once`, () => {
    const { document, window, classes, SplitPaneManager, fits } = fixture();
    const handle = Object.assign(new EventTarget(), {
      dataset: {}, classList: classes(), nextElementSibling: { style: {} },
      parentElement: { getBoundingClientRect: () => ({ width: 500 }) },
    });
    const first = { style: { flexBasis: '' } };
    const ratios: unknown[] = [];
    document.addEventListener('split-ratio-changed', e => ratios.push((e as CustomEvent).detail));
    (SplitPaneManager as any).attachResizeHandler(handle, { id: 'branch', direction: 'horizontal', ratio: 0.5 }, handle.parentElement, first);
    const down = (button: number) => handle.dispatchEvent(Object.assign(new Event('mousedown'), { button, clientX: 250 }));
    down(0);
    assert.ok(document.body.classList.contains('split-resizing'));
    document.dispatchEvent(Object.assign(new Event('mousemove'), { clientX: 300 }));
    (finish === 'blur' ? window : document).dispatchEvent(new Event(finish));
    assert.equal(document.body.classList.contains('split-resizing'), false);
    assert.equal(handle.classList.contains('split-resize-active'), false);
    document.dispatchEvent(Object.assign(new Event('mousemove'), { clientX: 400 }));
    document.dispatchEvent(new Event('mouseup'));
    window.dispatchEvent(new Event('blur'));
    assert.equal(first.style.flexBasis, '60%');
    assert.equal(fits(), 1);
    assert.deepEqual(ratios, [{ branchId: 'branch', ratio: 0.6 }]);
    down(2);
    assert.equal(document.body.classList.contains('split-resizing'), false);
  });
}
