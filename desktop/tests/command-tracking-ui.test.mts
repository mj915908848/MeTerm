import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function harness() {
  const read = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
  const ui: Record<string, Function> = {};
  const deps = {
    t: (key: string) => key === 'aiHistory' ? '历史记录' : key,
    resultLabel: ({ exitCode }: { exitCode: number }) => exitCode ? '✗' : '✓',
  };
  const js = ts.transpile(read('command-result-ui.ts'), { module: ts.ModuleKind.CommonJS });
  new Function('exports', 'require', js)(ui, () => deps);

  // Isolate the manager method from Tauri and the global keyboard listeners.
  const ast = ts.createSourceFile('ai-capsule.ts', read('ai-capsule.ts'), ts.ScriptTarget.Latest, true);
  const declaration = ast.statements.find(ts.isClassDeclaration)!;
  const sync = declaration.members.find(m => ts.isMethodDeclaration(m) && m.name.getText() === 'syncCommandTracking')!;
  const source = ts.transpile('class Manager {' + sync.getText() + '}', { target: ts.ScriptTarget.ES2022 });
  const Manager = new Function('clearResult', source + '\nreturn Manager')(ui.clearResult);
  return { manager: new Manager(), showResult: ui.showResult };
}

function pane(historyOpen: boolean) {
  const button = { dataset: { action: 'history' } as Record<string, string>, title: '历史记录' };
  const element = {
    querySelector(selector: string) {
      if (selector === '.ai-bar-input.searching') return { value: 'git' };
      if (selector === '.ai-bar-btn-history') return button;
      if (selector === '.ai-bar-btn-history[data-result]' && 'result' in button.dataset) return button;
      return null;
    },
  };
  return { element, button, historyOpen };
}

test('tracking toggle clears both visible and detached results and preserves the open search', () => {
  const { manager, showResult } = harness();
  const active = pane(true);
  const detached = pane(false);
  const idle = pane(false);
  idle.button.title = 'Custom shortcut';
  manager.capsules = new Map([['a', active], ['b', detached], ['c', idle]]);
  const searches: string[] = [];
  manager.renderHistoryPanel = (instance: unknown, query: string) => {
    assert.equal(instance, active);
    searches.push(query);
  };
  showResult(active, { exitCode: 0 }, {});
  showResult(detached, { exitCode: 1 }, {});
  assert.equal(active.button.dataset.success, 'true');
  assert.equal(detached.button.dataset.success, 'false');

  for (const enabled of [false, true]) {
    manager.syncCommandTracking(enabled);
    for (const { button } of [active, detached]) {
      assert.deepEqual(button.dataset, { action: 'history' });
      assert.equal(button.title, '历史记录');
    }
    assert.equal(idle.button.title, 'Custom shortcut');
  }
  assert.deepEqual(searches, ['git', 'git']);
});
