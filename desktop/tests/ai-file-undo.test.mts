import { withControls } from './ui-fixture.mts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

class Element {
  children: Element[] = [];
  textContent = '';
  isConnected = true;
  disabled = false;
  onclick?: () => Promise<void>;
  append(...nodes: Element[]) { this.children.push(...nodes); }
  insertBefore(node: Element) { this.children.splice(1, 0, node); }
  contains(node: Element) { return this.children.includes(node); }
  remove() { this.isConnected = false; }
}

function setup(remote = true) {
  const container = new Element();
  const state = { chatPanel: { querySelector: () => container }, isStreaming: false, restoringFile: false };
  const calls: any[] = [];
  const gate = { live: true, approve: async () => true, conflict: false };
  const dependencies: Record<string, unknown> = {
    './i18n': { getLanguage: () => 'en' },
    '@tauri-apps/plugin-dialog': { confirm: () => gate.approve() },
    '@tauri-apps/api/core': { invoke: async (...args: unknown[]) => {
      calls.push(args);
      if (gate.conflict) throw 'file_version_conflict';
    } },
  };
  const source = readFileSync(new URL('../src/ai-file-undo.ts', import.meta.url), 'utf8');
  const js = ts.transpile(withControls(source), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS });
  const mod: any = {};
  new Function('require', 'exports', 'document', js)((name: string) => dependencies[name], mod, { createElement: () => new Element() });
  const record = mod.createFileRecorder(state, remote ? { kind: 'ssh', displayName: 'example' } : { kind: 'local' },
    'original-session', () => gate.live, () => gate.live);
  const add = (path = '/file') => {
    record(path, { before: 'old\r\n', after: 'new\n' });
    const row = container.children[0].children[1];
    return { button: row.children[3], status: row.children[1] };
  };
  return { calls, gate, add, state };
}

test('undo sends exact original bytes and expected version only to the original transport', async () => {
  for (const remote of [true, false]) {
    const { add, calls } = setup(remote);
    const { button } = add();
    await button.onclick!();
    assert.deepEqual(calls, [[remote ? 'sftp_write_file' : 'agent_write_file', {
      path: '/file', content: 'old\r\n', expectedContent: 'new\n', ...(remote ? { sessionId: 'original-session' } : {}),
    }]]);
    assert.equal(button.isConnected, false);
  }
});

test('undo refuses running tasks, cancelled confirmation and a session lost during approval', async () => {
  const { add, state, gate, calls } = setup();
  const { button } = add();
  state.isStreaming = true;
  await button.onclick!();
  state.isStreaming = false;
  gate.approve = async () => false;
  await button.onclick!();
  gate.approve = async () => { gate.live = false; return true; };
  await button.onclick!();
  assert.equal(state.restoringFile, false);
  assert.deepEqual(calls, []);
});

test('conflict keeps undo available and eviction drops the oldest snapshot', async () => {
  const { add, gate } = setup();
  const { button, status } = add();
  gate.conflict = true;
  await button.onclick!();
  assert.match(status.textContent, /Nothing overwritten/);
  assert.equal(button.disabled, false);
  for (let i = 0; i < 8; i++) add('/another' + i);
  assert.equal(button.isConnected, false);
  assert.match(status.textContent, /expired/);
});
