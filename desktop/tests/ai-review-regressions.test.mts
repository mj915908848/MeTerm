import { withControls } from './ui-fixture.mts';
import { validateToolArguments } from '../src/ai-tool-arguments.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { abortableOperation } from '../src/ai-abortable-operation.ts';
import { decidePermission, requiresReadScopeConfirmation } from '../src/ai-permission-rules.ts';
import { parseToolArguments } from '../src/ai-provider-wire.ts';

const source = (file: string) => ts.createSourceFile(file, readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
function find(file: string, predicate: (node: ts.Node) => boolean): ts.Node {
  let found: ts.Node | undefined;
  const visit = (node: ts.Node) => { if (predicate(node)) found = node; else ts.forEachChild(node, visit); };
  visit(source(file)); assert.ok(found); return found;
}
const compile = (code: string) => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS } }).outputText;
const method = (name: string) => find('ai-agent.ts', node => ts.isMethodDeclaration(node) && node.name.getText() === name).getText();

function summaryHarness() {
  const fn = find('ai-agent-compact.ts', node => ts.isFunctionDeclaration(node) && node.name?.text === 'callLLMOnce');
  const timers = new Map<number, () => void>(); let next = 0;
  const call = new Function('abortableOperation', 'setTimeout', 'clearTimeout', compile(fn.getText()) + ';return callLLMOnce;')(
    abortableOperation, (cb: () => void) => { timers.set(++next, cb); return next; }, (id: number) => timers.delete(id),
  );
  return { call, timers };
}
test('summary cancellation settles without provider callbacks and clears its deadline', async () => {
  const { call, timers } = summaryHarness(); const ctl = new AbortController(); let observed: AbortSignal;
  const pending = call({ chat: (_: unknown, __: unknown, signal: AbortSignal) => { observed = signal; } }, [], ctl.signal);
  ctl.abort(); await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(observed!.aborted, true); assert.equal(timers.size, 0);
});
test('summary deadline aborts the provider and clears timers', async () => {
  const { call, timers } = summaryHarness(); let observed: AbortSignal;
  const pending = call({ chat: (_: unknown, __: unknown, signal: AbortSignal) => { observed = signal; } }, []);
  [...timers.values()][0](); await assert.rejects(pending, /timed out/);
  assert.equal(observed!.aborted, true); assert.equal(timers.size, 0);
});
test('already cancelled summary never starts; normal summary still completes', async () => {
  const { call, timers } = summaryHarness(); const ctl = new AbortController(); ctl.abort();
  await assert.rejects(call({ chat: () => assert.fail('provider started') }, [], ctl.signal), { name: 'AbortError' });
  assert.equal(await call({ chat: (_: unknown, cb: any) => cb.onComplete('summary') }, []), 'summary');
  assert.equal(timers.size, 0);
});
test('agent abort reaches the first-iteration compact controller', () => {
  const Agent = new Function('require', compile(`class Agent { ${method('abort')} }`) + ';return Agent;')(
    () => ({ cancelAllAgentTransfers: async () => {} }),
  );
  const agent = new Agent(); const ctl = new AbortController();
  agent.compactController = ctl; agent.abortController = null; agent.abort();
  assert.equal(ctl.signal.aborted, true); assert.equal(agent.compactController, null);
});

function approvalHarness() {
  const loop = find('ai-agent.ts', node => ts.isForOfStatement(node) && node.expression.getText() === 'response.toolCalls');
  const enclosing = loop.parent as ts.Block;
  const index = enclosing.statements.indexOf(loop as ts.Statement);
  const after = enclosing.statements[index + 1]; assert.ok(ts.isIfStatement(after));
  const preflight = find('ai-agent-preflight.ts', node => ts.isFunctionDeclaration(node) && node.name?.text === 'preflightReadScopeConfirmation').getText().replace(/^export\s+/, '');
  const resolveLocalToolPath = find('ai-tools-core.ts', node => ts.isFunctionDeclaration(node) && node.name?.text === 'resolveLocalToolPath').getText().replace(/^export\s+/, '');
  const resolvePaneTarget = find('ai-tools-core.ts', node => ts.isFunctionDeclaration(node) && node.name?.text === 'resolvePaneTarget').getText().replace(/^export\s+/, '');
  const body = `async check(response,callbacks) { const profile=this.profile ?? 'full', commandLooksMutating=this.mutates, allowed=this.allowed ?? (()=>true), sessionId='test', iteration=1, permMode=this.mode ?? 'acceptSafe', permRules=[], decisions=new Map(), terminalsWritten=new Set(); const toolCtx={resumingTask:this.resumingTask,abortSignal:this.abortController.signal, sessionId, cwd:'/workspace', isSSH:false, panes:[{isDefaultTarget:true, cwd:'/workspace', isSSH:false}]}; ${loop.getText()} ${after.getText()} return decisions; }`;
  let preflightCalls = 0;
  const Agent = new Function('validateToolArguments', 'hooks', 'SCOPED_READ_TOOLS', 'invoke', 'decidePermission', 'requiresReadScopeConfirmation', 'abortableOperation',
    'TERMINAL_INPUT_TOOLS', 'TERMINAL_WRITE_TOOLS', 'terminalSessionFor', 'checkTerminalInput', 'terminalConfirmArgs', 'parseToolArguments',
    compile(`${resolveLocalToolPath}\n${resolvePaneTarget}\n${preflight}\nclass Agent { ${method('completeAbortedToolBatch')} ${body} }`) + ';return Agent;')(
    validateToolArguments, { emitPreToolUse: async () => ({}) },
    new Set(['read_file', 'grep_search', 'glob_search', 'list_directory']),
    async (command: string, args: { path: string; workspaceRoot: string }) => {
      preflightCalls++;
      assert.equal(command, 'agent_read_path_requires_confirmation');
      assert.match(args.path, /^\/outside\//);
      assert.equal(args.workspaceRoot, '/workspace');
      return { canonicalPath: args.path, requiresConfirmation: true };
    },
    decidePermission,
    requiresReadScopeConfirmation,
    abortableOperation,
    new Set(['type_text', 'press_keys']),
    new Set(['run_command', 'type_text', 'press_keys']),
    () => null,
    () => assert.fail('terminal input check reached for a read tool'),
    (args: Record<string, unknown>) => args,
    parseToolArguments,
  );
  const agent = new Agent(); agent.messages = []; agent.aborted = false;
  agent.abortController = new AbortController(); agent.toolRegistry = { get: (name: string) => ({
    definition: { name, parameters: { properties: { path: { type: 'string' }, command: { type: 'string' }, content: { type: 'string' } },
      required: name === 'write_file' ? ['path', 'content'] : [] } },
    requiresConfirm: () => false, isDestructive: () => false }) };
  return { agent, get preflightCalls() { return preflightCalls; } };
}
for (const count of [1, 3]) test(`approval cancellation settles and pairs all ${count} tool calls`, async () => {
  const harness = approvalHarness(); const { agent } = harness;
  const calls = Array.from({ length: count }, (_, i) => ({ id: String(i), function: { name: 'read_file', arguments: JSON.stringify({ path: `/outside/${i}.txt` }) } }));
  agent.messages.push({ role: 'assistant', tool_calls: calls });
  let notify: () => void; const started = new Promise<void>(resolve => { notify = resolve; });
  let aborted = 0; let confirmations = 0;
  const pending = agent.check({ toolCalls: calls }, { onConfirmRequired: (name: string, args: { path: string }) => { confirmations++; assert.equal(name, 'read_file'); assert.match(args.path, /^\/outside\//); notify!(); return new Promise(() => {}); }, onAborted: () => aborted++ });
  await started; agent.aborted = true; agent.abortController.abort(); await pending;
  assert.equal(harness.preflightCalls, 1);
  assert.equal(confirmations, 1);
  assert.equal(aborted, 1);
  assert.deepEqual(agent.messages.filter((m: any) => m.role === 'tool').map((m: any) => m.tool_call_id), calls.map(c => c.id));
  agent.completeAbortedToolBatch(calls, {});
  assert.equal(agent.messages.length, count + 1);
});
test('settings panel saves only the current patch after another panel changes a field', () => {
  const fn = find('settings.ts', node => ts.isFunctionDeclaration(node) && node.name?.text === 'update');
  let stored = { fontSize: 14, opacity: 1 }; const patches: any[] = [];
  let refreshes = 0;
  const update = new Function('updateSettings', 'onSettingsChange', 'discovery', compile(`let current; ${fn.getText()}`) + ';return update;')(
    (patch: any) => { patches.push(patch); stored = { ...stored, ...patch }; return stored; }, () => {},
    { scheduleRefresh: () => { refreshes++; } },
  );
  update({ fontSize: 16 }); stored.fontSize = 20; update({ opacity: 0.5 });
  assert.equal(refreshes, 2);
  assert.deepEqual(patches, [{ fontSize: 16 }, { opacity: 0.5 }]);
  assert.deepEqual(stored, { fontSize: 20, opacity: 0.5 });
});

test('cancelling approval removes the card, clears its timer and ignores late clicks', async () => {
  class Element {
    children: Element[] = []; dataset = {}; innerHTML = ''; disabled = false; removed = false;
    classList = { add: () => {} }; handlers: Record<string, () => void> = {};
    scrollTop = 0; scrollHeight = 0;
    appendChild(node: Element) { this.children.push(node); }
    querySelector() { return this.children[0]; }
    addEventListener(name: string, handler: () => void) { this.handlers[name] = handler; }
    remove() { this.removed = true; }
  }
  const fn = find('ai-capsule-tool-ui.ts', node => ts.isFunctionDeclaration(node) && node.name?.text === 'showConfirmCard');
  const timers = new Set<number>();
  const show = new Function('document', 'TOOL_COLORS', 'toolIcon', 'toolDisplayName', 'escapeHtml', 'approveIcon', 'rejectIcon', 'editIcon', 'notifyAgentWaiting', 'statusIcon', 't', 'scrollChatToEnd', 'setTimeout', 'clearTimeout',
    compile(withControls(fn.getText().replace('export ', ''))) + ';return showConfirmCard;')(
    { createElement: () => new Element() }, {}, () => '', () => '', (s: string) => s, () => '', () => '', () => '', () => {}, () => '', (k: string) => k, () => {},
    () => { timers.add(1); return 1; }, (id: number) => timers.delete(id),
  );
  const ctl = new AbortController(); const container = new Element();
  const pending = show({ agent: { cancellationSignal: ctl.signal }, chatPanel: { querySelector: () => container } }, 'run_command', { command: 'echo test' });
  const card = container.children[0]; const approve = card.children[2].children[0];
  ctl.abort(); assert.equal(await pending, false);
  assert.equal(card.removed, true); assert.equal(approve.disabled, true); assert.equal(timers.size, 0);
  approve.handlers.click(); assert.equal(await pending, false);
});

test('resuming asks again for commands and writes even under bypass and respects plan denial', async () => {
  for (const mode of ['bypass', 'plan']) {
    const { agent } = approvalHarness();
    agent.mode = mode;
    agent.resumingTask = true;
    const approvals: string[] = [];
    const toolCalls = ['run_command', 'write_file', 'edit_file'].map(name => ({
      id: name, function: { name, arguments: '{"path":"/example","command":"echo test","content":"text"}' },
    }));
    const decisions = await agent.check({ toolCalls }, {
      onConfirmRequired: async (name: string) => { approvals.push(name); return false; },
    });
    for (const { id } of toolCalls) assert.equal(decisions.get(id).kind, 'reject');
    assert.deepEqual(approvals, mode === 'plan' ? [] : ['run_command', 'write_file', 'edit_file']);
  }
});

test('a missing write payload is rejected before permission prompts', async () => {
  const { agent } = approvalHarness();
  const toolCalls = [{ id: 'bad', function: { name: 'write_file', arguments: '{"path":"/example"}' } }];
  const decisions = await agent.check({ toolCalls }, {
    onConfirmRequired: () => assert.fail('invalid writes must not request approval'),
  });
  assert.equal(decisions.get('bad').kind, 'reject');
  assert.match(decisions.get('bad').message, /content/);
});

test('a provider cannot dispatch a tool omitted from the request even in bypass mode', async () => {
  const { agent } = approvalHarness();
  agent.mode = 'bypass';
  agent.allowed = (name: string) => name === 'read_file';
  const toolCalls = [{ id: 'unexpected', function: { name: 'write_file', arguments: '{"path":"x","content":"data"}' } }];
  const decisions = await agent.check({ toolCalls }, {
    onConfirmRequired: () => assert.fail('unavailable tools cannot request approval'),
  });
  assert.equal(decisions.get('unexpected').kind, 'reject');
  assert.match(decisions.get('unexpected').message, /unavailable/);
});

test('inspection rejects known changes before a permission prompt', async () => {
  const { agent } = approvalHarness();
  agent.profile = 'inspect';
  agent.mutates = (command: string) => command === 'touch example';
  const toolCalls = [{ id: 'change', function: { name: 'run_command', arguments: '{"command":"touch example"}' } }];
  const decisions = await agent.check({ toolCalls }, {
    onConfirmRequired: () => assert.fail('inspection should not ask to approve a change'),
  });
  assert.equal(decisions.get('change').kind, 'reject');
  assert.match(decisions.get('change').message, /Inspection/);
});

test('editing a second command disables original approval and preserves the locked pane and final history', async () => {
  const { pendingTool } = await import('../src/ai-task-resume.ts');
  const { stepResult } = await import('../src/ai-tool-progress.ts');
  const { entriesForHistory } = await import('../src/ai-chat-history-store.ts');
  class Element {
    children: Element[] = []; dataset = {}; innerHTML = ''; textContent = ''; value = '';
    disabled = false; removed = false; replacement?: Element; className = '';
    handlers: Record<string, () => void> = {};
    classList = { add() {} };
    appendChild(node: Element) { this.children.push(node); }
    querySelector() { return this.children[0]; }
    querySelectorAll() { return this.children.filter(n => n.className === 'ai-tool-card'); }
    replaceWith(node: Element) { this.replacement = node; }
    addEventListener(name: string, handler: () => void) { this.handlers[name] = handler; }
    focus() {}
    remove() { this.removed = true; }
  }
  const container = new Element();
  const noop = () => '';
  const deps = {
    document: { createElement: () => new Element() }, TOOL_COLORS: {}, toolIcon: noop,
    toolDisplayName: noop, escapeHtml: String, approveIcon: noop, rejectIcon: noop, editIcon: noop,
    notifyAgentWaiting: noop, statusIcon: noop, t: String, scrollChatToEnd: noop, toolArgsInline: noop,
    spinnerIcon: noop, setStep: (_card: Element, step: any) => assert.equal(step.pane, 3),
    appendToolCardGrouped: (parent: Element, card: Element) => parent.appendChild(card),
    pendingTool, stepResult,
  };
  const functions = ['appendToolCallCard', 'showConfirmCard', 'updateToolResultCard'];
  const code = functions.map(name => find('ai-capsule-tool-ui.ts', node =>
    ts.isFunctionDeclaration(node) && node.name?.text === name).getText().replace('export ', '')).join('\n');
  const [append, show, finish] = new Function(...Object.keys(deps),
    compile(withControls(code)) + ';return [' + functions.join(',') + '];')(...Object.values(deps));
  const instance: any = { agent: {}, state: { activeRunTargetPaneNumber: 3 }, messages: [],
    chatPanel: { querySelector: () => container } };
  const args = { command: 'original' };
  append(instance, 'run_command', { command: 'first' }, noop);
  append(instance, 'run_command', args, noop);
  const decision = show(instance, 'run_command', args);
  const [first, second, card] = container.children;
  const [approve, , edit] = card.children[2].children;
  edit.handlers.click();
  assert.ok(approve.disabled && approve.removed && edit.disabled);
  approve.handlers.click();
  const [input, run] = card.children[1].replacement!.children;
  input.value = '  ';
  run.handlers.click();
  input.value = 'grep -c "two words" file';
  run.handlers.click();
  assert.equal(await decision, input.value);
  assert.equal(second.children[0].textContent, '$ ' + input.value);
  assert.equal(first.children[0].textContent, '');
  assert.equal(args.command, 'original');
  instance.state.activeRunTargetPaneNumber = 4;
  instance.chatPanel = null;
  const history: string[] = [];
  const record = (_: unknown, cmd: string) => history.push(cmd);
  finish(instance, 'run_command', 'Rejected before dispatch', true, record);
  finish(instance, 'run_command', '[status: completed, exit: 1]\n0', false, record);
  assert.deepEqual(history, [input.value]);
  const saved = JSON.parse(JSON.stringify(entriesForHistory(instance.messages)));
  assert.equal(saved[0].args.command, 'first');
  assert.equal(saved[1].paneNumber, 3);
  assert.equal(saved[1].args.command, input.value);
  assert.equal(stepResult('run_command', saved[1].result, saved[1].isError, saved[1].args.command).status, 'no_match');
});
