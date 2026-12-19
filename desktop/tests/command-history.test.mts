import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { suggestCommand } from '../src/cmd-completion-history.ts';

function fixture() {
  const stored = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  };
  const saved = { username: 'ops', host: 'example.test', port: 22 };
  const live = { ...saved, port: 2222 };
  const deps: Record<string, unknown> = {
    './app-state': { sshConfigMap: new Map([['live', saved], ['pending', saved]]) },
    './drawer': { DrawerManager: { getServerInfo: (id: string) => id === 'live' ? live : null } },
  };
  const js = ts.transpile(readFileSync(new URL('../src/command-history.ts', import.meta.url), 'utf8'),
    { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const api = {} as typeof import('../src/command-history.ts');
  new Function('exports', 'require', 'localStorage', js)(api, (id: string) => deps[id], localStorage);
  return { ...api, stored, localStorage };
}

test('completion reads existing local and SSH histories, preferring live connection metadata', () => {
  const { stored, loadHistory, getHistoryKey, saveHistory } = fixture();
  stored.set('meterm-ai-history:local', '[{"command":"git status"}]');
  stored.set('meterm-ai-history:ops@example.test:22', '[{"command":"git log"}]');
  const suggest = (id: string) => suggestCommand('git', '', loadHistory(getHistoryKey(id)), () => null);
  assert.equal(suggest('local'), 'git status');
  assert.equal(suggest('pending'), 'git log');
  assert.equal(suggest('live'), null);
  const entries = [{ command: 'git branch', source: 'manual' as const, timestamp: 1, cwd: '/src', exitCode: 0 }];
  saveHistory(getHistoryKey('live'), entries);
  assert.equal(stored.get('meterm-ai-history:ops@example.test:2222'), JSON.stringify(entries));
  assert.equal(suggest('live'), 'git branch');
  assert.equal(suggest('pending'), 'git log');
});

test('invalid history and unavailable storage do not break terminal input', () => {
  const { stored, localStorage, loadHistory, saveHistory } = fixture();
  for (const value of ['{', '{}', 'null', '[null,{},{"command":2}]']) {
    stored.set('meterm-ai-history:local', value);
    assert.deepEqual(loadHistory('local'), []);
  }
  localStorage.getItem = localStorage.setItem = () => { throw new Error('storage disabled'); };
  assert.deepEqual(loadHistory('local'), []);
  assert.doesNotThrow(() => saveHistory('local', []));
});
