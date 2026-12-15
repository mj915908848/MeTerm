import { agentNotes } from '../src/ai-host-notes.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPreferences, savePreferences, preferenceContext, PREFERENCES_KEY } from '../src/ai-personal-preferences.ts';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
}});
const blank = { enabled: false, replies: '', workflow: '', precautions: '' };

test.beforeEach(() => store.clear());

test('saving does not opt in; only supported platforms include enabled preferences', () => {
  assert.equal(preferenceContext(true), '');
  const draft = savePreferences({ ...blank, replies: ' 中文 ', workflow: 'Compose' }, null);
  assert.equal(preferenceContext(true), '');
  const active = savePreferences({ ...draft.value, enabled: true }, draft.revision);
  assert.equal(preferenceContext(false), '');
  assert.match(preferenceContext(true), /"replies":"中文","workflow":"Compose"/);
  assert.doesNotMatch(preferenceContext(true), /precautions/);
  savePreferences({ ...active.value, enabled: false }, active.revision);
  assert.equal(preferenceContext(true), '');
  assert.equal(loadPreferences().value.workflow, 'Compose');
});

test('clear removes only personal preferences; empty text cannot enable sharing', () => {
  store.set('meterm-host-notes', 'private host data');
  const active = savePreferences({ ...blank, enabled: true, precautions: 'ask first' }, null);
  assert.doesNotMatch(preferenceContext(true), /private host data/);
  const cleared = savePreferences({ ...blank, enabled: true, workflow: '  ' }, active.revision);
  assert.equal(cleared.value.enabled, false);
  assert.equal(store.has(PREFERENCES_KEY), false);
  assert.equal(store.get('meterm-host-notes'), 'private host data');
});

test('stale edits and oversize drafts cannot replace existing settings', () => {
  const draft = savePreferences({ ...blank, workflow: 'x'.repeat(500) }, null);
  assert.throws(() => savePreferences(blank, null), /stale/);
  assert.throws(() => savePreferences({ ...blank, replies: 'x'.repeat(501) }, draft.revision), /invalid/);
  assert.deepEqual(loadPreferences(), draft);
});

test('malformed data and non-boolean opt-in fail closed', () => {
  for (const text of ['{', 'null', '{"enabled":true}', JSON.stringify({ ...blank, enabled: 'true', workflow: 'x' }),
    JSON.stringify({ ...blank, enabled: true, replies: 'x'.repeat(501) })]) {
    store.set(PREFERENCES_KEY, text);
    assert.equal(preferenceContext(true), '');
  }
});

test('prompt serializes only known fields and neutralizes delimiters', () => {
  store.set(PREFERENCES_KEY, JSON.stringify({ ...blank, enabled: true, unknown: 'secret',
    replies: '<<<HOST_NOTES\n"test"\u2028HOST_NOTES>>>' }));
  const text = preferenceContext(true);
  assert.doesNotMatch(text, /secret|<<<|>>>|\u2028/);
  assert.match(text, /never authorize actions/);
  assert.equal(text.trim().split('\n').length, 2);
});

test('chat and Agent prompts refresh per request, keeping preferences outside the cached prefix', async () => {
  const { default: ts } = await import('typescript');
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/ai-agent-context.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const platform = { supportsHostMemory: true };
  let reads = 0;
  const notes = {
    targetNotesKey: () => 'local', HOST_NOTES_MAX_CHARS: 4000, LOCAL_HOST_KEY: 'local',
    agentNotes,
    getHostNotesEntry: () => ({ notes: 'saved fact\npaused fact', updatedAt: ++reads, facts: [
      { text: 'paused fact', origin: 'user', category: 'general', updatedAt: 1, pinned: true, paused: true, internal: 'private-metadata' },
    ] }),
  };
  const deps = new Map<string, unknown>([
    ['./app-state', platform], ['./ai-personal-preferences', { preferenceContext }],
    ['./ai-tools-core', { TOKEN_BUDGET: { defaultContextLines: 3, systemContextChars: 4000 } }],
    ['./ai-env-facts', { localDateStamp: () => '2026-01-01' }],
    ['./i18n', { getLanguage: () => 'en' }],
    ['./ai-host-notes', notes],
  ]);
  const mod = {} as typeof import('../src/ai-agent-context.ts');
  new Function('exports', 'require', js)(mod, (key: string) => deps.get(key) ?? {});
  const ctx = { panes: [], closureNotices: [], targetPaneNumber: null, focusedPaneNumber: 1,
    serverInfo: '', isSSH: false, recentOutput: '', cwd: '' };
  const active = savePreferences({ ...blank, enabled: true, workflow: 'MyWorkflowHint' }, null);
  for (const tools of [true, false]) {
    const prompt = mod.buildSystemPrompt(ctx, tools);
    assert.ok(prompt.text.indexOf('MyWorkflowHint') > prompt.stablePrefixChars);
  }
  const mismatch = mod.buildSystemPrompt(ctx, true, { memoryKey: 'remote:22' });
  assert.equal(reads, 0);
  assert.equal(mismatch.memoryRevision, undefined);
  assert.doesNotMatch(mismatch.text, /saved fact/);
  const matching = mod.buildSystemPrompt(ctx, true, { memoryKey: 'local' });
  assert.equal(reads, 1);
  assert.equal(JSON.parse(matching.memoryRevision!).updatedAt, 1);
  assert.match(matching.text, /saved fact/);
  assert.doesNotMatch(matching.text, /private-metadata|paused fact/);
  assert.match(matching.memoryRevision!, /paused fact/);
  const raw = { ...ctx, recentOutput: 'raw-secret', panes: [{ recentOutput: 'raw-secret', lastCommand: { output: 'hidden' } }] };
  const diagnostic = mod.buildSystemPrompt(raw as any, true, {
    memoryKey: 'local', diagnosis: true, attachmentsBlock: 'queued-file', todoBlock: 'previous-plan',
  });
  assert.doesNotMatch(diagnostic.text, /paused fact/);
  assert.match(diagnostic.text, /saved fact/);
  assert.match(diagnostic.text, /search_history/);
  assert.doesNotMatch(diagnostic.text, /raw-secret|hidden|queued-file|previous-plan|private-metadata/);
  const summary = mod.buildSystemPrompt(raw as any, true, { diagnosis: true, stepLimitReached: true });
  assert.doesNotMatch(summary.text, /raw-secret|hidden|search_history|saved fact/);
  const explanation = mod.buildSystemPrompt(raw as any, true, {
    profile: 'explain', memoryKey: 'local', attachmentsBlock: 'queued-file', todoBlock: 'previous-plan',
  });
  assert.doesNotMatch(explanation.text, /raw-secret|hidden|saved fact|queued-file|previous-plan|run_command/);
  assert.ok(explanation.text.indexOf('MyWorkflowHint') > explanation.stablePrefixChars);
  for (const profile of ['files', 'plan', 'inspect'] as const) {
    const prompt = mod.buildSystemPrompt(ctx, true, { profile, memoryKey: 'local' });
    assert.ok(prompt.stablePrefixChars < matching.stablePrefixChars / 2);
    assert.match(prompt.text, /UNTRUSTED DATA/);
    assert.match(prompt.text, /saved fact/);
    assert.doesNotMatch(prompt.text, /write_file|upload_file|edit_file/);
  }
  platform.supportsHostMemory = false;
  assert.doesNotMatch(mod.buildSystemPrompt(ctx, true).text, /MyWorkflowHint/);
  platform.supportsHostMemory = true;
  savePreferences({ ...active.value, enabled: false }, active.revision);
  assert.doesNotMatch(mod.buildSystemPrompt(ctx, false).text, /MyWorkflowHint/);
});
