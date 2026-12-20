import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import * as retention from '../src/ai-agent-retention.ts';
import * as policy from '../src/ai-agent-compact-policy.ts';
import * as abort from '../src/ai-abortable-operation.ts';
import { trimHistory, compressContext, microCompact, estimateMessageTokens } from '../src/ai-agent-history.ts';
import { TerminalReads } from '../src/ai-terminal-context.ts';

function load(file: string, deps: Record<string, unknown>) {
  const code = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8');
  const js = ts.transpile(code, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const mod: any = {};
  new Function('exports', 'require', js)(mod, (key: string) => deps[key] ?? {});
  return mod;
}

const user = (content: string): any => ({ role: 'user', content });
const tool = (content: string): any => ({ role: 'tool', name: 'read_terminal', content, tool_call_id: 'repeat' });
const call = (): any => ({ role: 'assistant', content: '', tool_calls: [
  { id: 'repeat', function: { name: 'read_terminal', arguments: '{}' } },
] });

test('even a lossy model summary retains user limits once and forwards usage', async () => {
  const mod = load('ai-agent-compact', {
    './ai-provider': { contentToText: (s: string) => s },
    './ai-agent-retention': retention, './ai-agent-compact-policy': policy, './ai-abortable-operation': abort,
  });
  const usage = { input: 15, output: 2, cachedInput: 0, requests: 1 };
  const provider = { chat(_: unknown, cb: any) { cb.onComplete('summary', undefined, undefined, { usage }); } };
  const tail = [user('current question'), call(), tool('abc'), call(), tool('def'), user('latest')];
  const history = [user('Inspect A password=hidden'), retention.selfCheckMessage('internal reminder'),
    user('Do not restart'), call(), tool('irrelevant'), ...tail];
  let observed;
  const result = await mod.summarizeOlderMessages(history, provider, undefined, (u: unknown) => { observed = u; }, true);
  assert.deepEqual(observed, usage);
  assert.equal(result.length, 8);
  assert.match(result[0].content, /Inspect A/);
  assert.match(result[0].content, /Do not restart/);
  assert.doesNotMatch(result[0].content, /hidden|internal reminder|latest|current question/);
  assert.deepEqual(result.slice(-6), tail);
  const again = await mod.summarizeOlderMessages([...result, call(), tool('next')], provider, undefined, undefined, true);
  assert.equal(again.filter(retention.isTaskRetention).length, 1);
  assert.match(again[0].content, /Do not restart/);
  assert.doesNotMatch(again[0].content, /Previous conversation summary/);
});

test('trim keeps later calls with reused IDs and avoids duplicating live user messages', () => {
  const history = [user('no changes'), call(), tool('x'.repeat(61000)), user('current request'), call(), tool('kept')];
  trimHistory(history, true);
  assert.equal(history.length, 4);
  assert.match(history[0].content, /no changes/);
  assert.doesNotMatch(history[0].content, /current request/);
  assert.equal(history.at(-1).content, 'kept');
});

test('both compression paths keep status, recall handle and final error', () => {
  const text = '[status: completed, exit: 1]\n' + 'x'.repeat(5000) +
    'Full output saved as "out-abcd-2": read_output(' + 'x'.repeat(5000) + 'fatal: disk full';
  const history = [user('do not write'), call(), tool(text), call(), tool(text), call(), tool('recent')];
  microCompact(history, 800, 2, 0, true);
  const check = (s: string, budget: number) => {
    assert.ok(s.length <= budget);
    assert.match(s, /^\[status: completed, exit: 1\]/);
    assert.match(s, /out-abcd-2/);
    assert.match(s, /fatal: disk full/);
  };
  check(history[2].content, 800);
  assert.equal(history[4].content, text);
  compressContext(history, true);
  check(history.at(-3).content, 200);
  assert.match(history[0].content, /do not write/);
});

test('only identical live reads from the same session are collapsed, on the request copy', () => {
  const reads = new TerminalReads();
  const snapshot = 'log line\n'.repeat(500);
  const history = [tool(snapshot), tool(snapshot), tool(snapshot)];
  history.forEach((m, i) => reads.record(m, i === 1 ? 'b' : 'a'));
  const result = reads.prepare(history);
  assert.ok(estimateMessageTokens(result.history) < estimateMessageTokens(history));
  assert.match(result.history[0].content as string, /Same snapshot/);
  assert.equal(result.history[1], history[1]);
  assert.equal(result.history[2], history[2]);
  assert.equal(history[0].content, snapshot);
  assert.equal(reads.prepare([history[0], user('follow-up'), history[2]]).history[0], history[0]);
  history[2].content = 'new output';
  assert.equal(reads.prepare(history).history, history);
  assert.equal(reads.prepare([]).latest.size, 0);
});

test('command blocks skip buffer serialization only for Agent prompts, changed output stays live', () => {
  let calls = 0;
  let command: any = { command: 'pwd', exitCode: 0, output: 'ok' };
  let output = 'snapshot';
  const mod = load('ai-agent-context', {
    './tabs': { TabManager: { locateSession: () => null } },
    './terminal': { TerminalRegistry: { get: () => ({ shellState: { hookInjected: true } }),
      serializeBuffer: () => { calls++; return output; } } },
    './terminal-command-block': { lastCommandBlock: () => command },
    './drawer': { DrawerManager: { getServerInfo: () => ({ username: 'user', host: 'example', port: 22 }) } },
    './ai-host-facts': { remoteOsFor: () => undefined },
    './terminal-shell-type': { knownShellType: () => null },
    './ai-tools-core': { stripAnsi: (s: string) => s },
  });
  const reads = new Map([['a', output]]);
  const pane = () => mod.gatherContext('a', 20, { reads }).panes[0];
  assert.equal(pane().lastCommand, command);
  assert.equal(calls, 0);
  assert.equal(mod.gatherContext('a', 20).recentOutput, output);
  command = null;
  assert.equal(pane().repeatedRead, true);
  output = 'changed';
  assert.equal(pane().repeatedRead, false);
  assert.equal(calls, 3);
});

test('large final parallel batches survive overflow with previously shortened evidence', () => {
  const batch = Array.from({ length: 8 }, (_, i) => ({ ...tool('prefix ' + 'x'.repeat(6000) +
    'Full output saved as "out-abcd-7": read_output(' + 'x'.repeat(5000) + 'final fault'), tool_call_id: 'call-' + i }));
  const assistant = call();
  assistant.tool_calls = batch.map(m => ({ ...call().tool_calls[0], id: m.tool_call_id }));
  const history = [user('goal'), assistant, ...batch];
  microCompact(history, 800, 2, 0, true);
  compressContext(history, true);
  assert.deepEqual(history.slice(-9), [assistant, ...batch]);
  assert.match(batch[0].content, /out-abcd-7/);
  assert.match(batch[0].content, /final fault/);
});
