import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/session-actions.ts', import.meta.url), 'utf8');
const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });

function setup() {
  const calls: unknown[] = [];
  const state = {
    metermReady: true, port: 42, authToken: 'dev', settings: {},
    sshConfigMap: new Map([['ssh', { host: 'web' }], ['jump', { host: 'asset' }]]),
    jumpServerConfigMap: new Map([['jump', { config: 'gateway', asset: 'web', account: 'ops' }]]),
  };
  const deps: Record<string, unknown> = {
    './app-state': state,
    './tabs': { TabManager: {
      findTabBySessionId: (id: string) => id !== 'closed',
      addTab: () => calls.push('local'),
    } },
    './context-menu': { getDefaultShellPath: () => '' },
    './jumpserver-handler': { connectToAsset: (...args: string[]) => calls.push(args) },
  };
  const mod: any = {};
  const doc = { dispatchEvent: (event: CustomEvent) => calls.push([event.type, event.detail]) };
  new Function('exports', 'require', 'document', js)(mod, (key: string) => deps[key] ?? {}, doc);
  return { clone: mod.duplicateSession, calls };
}

test('duplicate uses the SSH workflow and prioritizes the original JumpServer account over SSH metadata', async () => {
  const { clone, calls } = setup();
  await clone('ssh');
  await clone('jump');
  assert.deepEqual(calls, [['ssh-clone-session', { host: 'web' }], ['gateway', 'web', 'ops']]);
});

test('closed and pending tabs never create a local terminal, local tabs still can', async () => {
  const { clone, calls } = setup();
  for (const id of ['', 'closed', 'pending-123', 'local']) await clone(id);
  assert.deepEqual(calls, ['local']);
});
