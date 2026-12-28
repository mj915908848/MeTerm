import { withControls } from './ui-fixture.mts';
import * as diagnosis from '../src/ai-diagnosis.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { interruptedRun, pendingTool, resumeContent, trackRun } from '../src/ai-task-resume.ts';
import { entriesForHistory } from '../src/ai-chat-history-store.ts';
import { buildRestoredMessages } from '../src/ai-agent-restore.ts';
import { hostsMatch } from '../src/ai-conversation-host.ts';

const turn = (): any => ({ type: 'user', content: 'original', timestamp: 1, runStatus: 'active' });
const tool = (command: string): any => ({ type: 'tool_call', toolName: 'run_command', args: { command },
  result: null, timestamp: 2, isError: false });

test('crash during a batch retains ordered results and never fills a stale pending call', () => {
  const first = tool('one'), second = tool('two'), stale = tool('old');
  const messages = [turn(), stale, turn(), first, { type: 'user', content: 'follow-up' }, second];
  assert.equal(pendingTool(messages, 'run_command'), first);
  first.result = '[status: completed, exit: 0]';
  assert.equal(pendingTool(messages, 'run_command'), second);
  const saved = JSON.parse(JSON.stringify(entriesForHistory(messages)));
  const recovery = interruptedRun(saved)!;
  assert.equal(recovery.count, 2);
  assert.equal(recovery.unverified, 1);
  const history = buildRestoredMessages(saved);
  assert.match(String(history.at(-1)?.content), /interrupted/);
  second.result = 'ok';
  assert.equal(pendingTool(messages, 'run_command'), undefined);
  assert.equal(stale.result, null);
});

test('error, cancellation and step limit remain resumable but completed and legacy turns do not', () => {
  for (const outcome of ['error', 'abort', 'limit', 'complete']) {
    const user = turn();
    const messages = [user];
    let saved: any[] = [];
    const save = () => { saved = structuredClone(entriesForHistory(messages)); };
    const cb = trackRun(user, {
      onToken() {}, onToolCall() { messages.push(tool('changed')); },
      onComplete: save, onError() {}, onAborted() {},
    }, save);
    cb.onToolCall!('run_command', {});
    assert.equal(interruptedRun(saved)?.unverified, 1);
    if (outcome === 'abort') cb.onAborted!(1);
    else if (outcome === 'error') cb.onError(new Error('offline'));
    else cb.onComplete('summary', undefined, outcome === 'limit');
    assert.equal(!!interruptedRun(saved), outcome !== 'complete');
    assert.equal(interruptedRun([...saved, { ...turn(), runStatus: 'done' }]), undefined);
  }
  assert.equal(interruptedRun([{ ...turn(), runStatus: undefined }]), undefined);
});

test('resume retains unanswered text and images without disturbing earlier replies', () => {
  const messages: any[] = [{ role: 'assistant', content: 'earlier' }, { role: 'user', content: 'original' },
    { role: 'user', content: [{ type: 'image', data: 'img' }] }];
  assert.deepEqual(resumeContent(messages, 'continue'), [
    { type: 'text', text: 'original' }, { type: 'image', data: 'img' }, { type: 'text', text: '\n\ncontinue' },
  ]);
  assert.equal(messages.length, 1);
});

test('resume requires a live matching target before and after confirmation and never automatically dispatches', async () => {
  class Element {
    children: Element[] = []; disabled = false; isConnected = true;
    onclick?: () => Promise<void>;
    append(...items: Element[]) { this.children.push(...items); }
    querySelector() { return null; }
  }
  const container = new Element();
  const host = { kind: 'local' };
  let target = { sessionId: 'a', paneNumber: 1, host };
  let confirm = async () => false;
  const deps: Record<string, any> = {
    './ai-task-resume': { interruptedRun },
    './ai-conversation-host': { hostsMatch },
    './ai-conversation-host-ui': { focusedRunTarget: () => target, conversationHostLabel: () => 'local' },
    './app-state': { isMacPlatform: true },
    './ai-diagnosis': diagnosis, './i18n': { getLanguage: () => 'en' },
    '@tauri-apps/plugin-dialog': { confirm: () => confirm() },
  };
  const source = readFileSync(new URL('../src/ai-task-resume-ui.ts', import.meta.url), 'utf8');
  const mod: any = {};
  new Function('require', 'exports', 'document', ts.transpile(withControls(source), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }))(
    (name: string) => deps[name], mod, { createElement: () => new Element() });
  const instance = { chatPanel: { querySelector: () => container }, conversationHost: host, messages: [turn()],
    state: {}, pendingImages: [], pendingAttachments: [] as string[], agent: { getTodos: () => [] } };
  const sent: string[] = [];
  mod.showResume(instance, (text: string) => { sent.push(text); return true; });
  const button = container.children[0].children.at(-1)!;
  assert.equal(sent.length, 0);
  await button.onclick!();
  confirm = async () => { target = { ...target, sessionId: 'other' }; return true; };
  await button.onclick!();
  confirm = async () => true;
  instance.pendingAttachments.push('file');
  await button.onclick!();
  assert.equal(sent.length, 0);
  instance.pendingAttachments = [];
  await Promise.all([button.onclick!(), button.onclick!()]);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /do not replay/);
  instance.messages[0].content = diagnosis.diagnosisRequest('offline', false);
  await button.onclick!();
  assert.ok(sent[1].startsWith(diagnosis.DIAGNOSIS));
});

test('repeated pauses count unresolved operations across continuations only', () => {
  const latest = { ...turn(), continuesTask: true };
  const run = interruptedRun([turn(), tool('unrelated'), turn(), tool('one'), latest, { ...tool('two'), result: '[status: completed, exit: 0]' }]);
  assert.deepEqual(run, { turn: latest, count: 2, unverified: 1 });
});

test('resume distinguishes a standalone grep miss from unverified earlier commands', () => {
  const result = '[status: completed, exit: 1]\n0';
  const miss = { ...tool("grep -c 'a|b' file"), result, isError: true };
  const pipeline = { ...tool('cat file | grep -c needle'), result };
  assert.equal(interruptedRun([turn(), miss])?.unverified, 0);
  assert.equal(interruptedRun([turn(), miss, pipeline])?.unverified, 1);
});
