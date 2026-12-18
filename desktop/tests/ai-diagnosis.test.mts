import test from 'node:test';
import assert from 'node:assert/strict';
import { failureDraft, redactEvidence, diagnosisToolAllowed, diagnosisRequest, terminalFailure } from '../src/ai-diagnosis.ts';

const result = { command: 'service app status', exitCode: 3 };
const block = { ...result, byAgent: false, output: 'failed to start' };

test('only matching hook evidence for the latest failed manual command is offered', () => {
  assert.equal(failureDraft(undefined, block, true), '');
  assert.equal(failureDraft({ ...result, exitCode: 0 }, block, true), '');
  assert.equal(terminalFailure({ shellState: { hookInjected: true, phase: 'ready' }, commandTracker: { latest: result, running: true } } as any, true), '');
  assert.match(failureDraft(result, block, true), /退出码 3[\s\S]*failed to start/);
  for (const changed of [{ command: 'other' }, { exitCode: 2 }, { byAgent: true }]) {
    assert.doesNotMatch(failureDraft(result, { ...block, ...changed }, false), /failed to start/);
  }
});

test('redaction removes common credentials, control characters and private keys before clipping', () => {
  const raw = [
    'curl https://user:secret123@example.org/test?token=qwerty&ok=true',
    'Authorization: Bearer abc123', 'Cookie: session=12345', 'DB_PASSWORD="one two"',
    'X-API-Key: secretvalue', '--password hunter2', '-----BEGIN RSA PRIVATE KEY-----',
    'private bytes', '-----END RSA PRIVATE KEY-----', 'useful\u202e error',
  ].join('\n');
  const clean = redactEvidence(raw);
  assert.doesNotMatch(clean, /secret123|qwerty|abc123|12345|one two|secretvalue|hunter2|private bytes|\u202e/);
  assert.match(clean, /useful error/);
  const draft = failureDraft(result, { ...block, output: 'x'.repeat(8000) + '\n' + raw }, false);
  assert.ok(draft.length <= 4800);
  assert.match(draft, /useful error/);
  assert.throws(() => diagnosisRequest(' ', true));
});

test('analysis never authorizes commands, files or unregistered tools', () => {
  for (const name of ['run_command', 'write_file', 'read_file', 'type_text', 'save_host_note', 'unknown']) {
    assert.equal(diagnosisToolAllowed(name, true), false);
  }
  assert.equal(diagnosisToolAllowed('search_history', false), false);
  assert.equal(diagnosisToolAllowed('search_history', true), true);
});

test('diagnosis does not read terminal buffers or collect a second pane', async () => {
  const { readFileSync } = await import('node:fs');
  const { default: ts } = await import('typescript');
  const source = readFileSync(new URL('../src/ai-agent-context.ts', import.meta.url), 'utf8');
  const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const tab = { focusedPaneId: 'b', paneNumbers: new Map([['a', 1], ['b', 2]]) };
  const deps: Record<string, any> = {
    './tabs': { TabManager: { locateSession: () => ({ tab }) } },
    './split-tree': { getAllLeaves: () => [{ id: 'a', sessionId: 'target' }, { id: 'b', sessionId: 'other' }] },
    './terminal': { TerminalRegistry: {
      get: (id: string) => { assert.equal(id, 'target'); return { shellState: { hookInjected: true } }; },
      serializeBuffer: () => assert.fail('read raw output'),
    } },
    './terminal-command-block': { lastCommandBlock: () => assert.fail('read raw command') },
    './drawer': { DrawerManager: { getServerInfo: () => ({ username: 'user', host: 'example', port: 22 }) } },
    './ai-host-facts': { remoteOsFor: () => undefined },
    './terminal-shell-type': { knownShellType: () => null },
  };
  const mod: any = {};
  new Function('exports', 'require', js)(mod, (key: string) => deps[key] ?? {});
  const ctx = mod.gatherContext('target', 20, { targetPaneNumber: 1, diagnosis: true });
  assert.equal(ctx.panes.length, 1);
  assert.equal(ctx.panes[0].sessionId, 'target');
  assert.equal(ctx.recentOutput, '');
  assert.equal(ctx.panes[0].lastCommand, undefined);
});
