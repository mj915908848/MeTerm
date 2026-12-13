import test from 'node:test';
import assert from 'node:assert/strict';
import { ExperienceEvidence, safeLesson, splitLesson, streamAnswer, suggestionsEnabled, EXPERIENCE_SETTING } from '../src/ai-experience.ts';
import { memorySnapshot, updateMemory, getHostNotes } from '../src/ai-host-notes.ts';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
}});
const success = '[status: completed, exit: 0]\nready';
test('one step, unknown exit, failed check, or unverified change cannot invite a lesson', () => {
  const e = new ExperienceEvidence();
  e.observe('run_command', success, false);
  assert.equal(e.canSuggest(false), false);
  for (const result of ['[status: timeout]', '[status: completed, exit: -1]', '[status: completed, exit: 1]\n' + success]) {
    e.observe('run_command', result, false);
    assert.equal(e.canSuggest(false), false);
  }
  e.observe('run_command', success, true);
  assert.equal(e.canSuggest(false), false);
  e.observe('watch_terminal', '[pane: 2]\n[status: completed, elapsed: 2s, exit: 0]', false);
  assert.equal(e.canSuggest(true), false);
  assert.equal(e.canSuggest(false), true);
  e.observe('edit_file', 'ok', false);
  assert.equal(e.canSuggest(false), false);
});

test('plan updates preserve evidence while a host-note tool call prevents a second prompt', () => {
  const e = new ExperienceEvidence();
  e.observe('edit_file', 'done', false);
  e.observe('read_file', 'verified contents', false);
  e.observe('todo_write', 'done', false);
  assert.equal(e.canSuggest(false), true);
  e.observe('save_host_note', 'rejected', true);
  e.observe('run_command', success, false);
  assert.equal(e.canSuggest(false), false);
});

test('only the final standalone marker is extracted, never fenced examples or questions', () => {
  assert.deepEqual(splitLesson('正常。\r\n[MeTerm lesson] 重载后检查服务状态。\n'),
    { answer: '正常。', lesson: '重载后检查服务状态。' });
  for (const answer of ['hello', '[MeTerm lesson] alone', '~~~\n[MeTerm lesson] code', 'OK\n[MeTerm lesson] detail\nmore']) {
    assert.deepEqual(splitLesson(answer), { answer });
  }
  assert.deepEqual(splitLesson('继续？\n[MeTerm lesson] done'), { answer: '继续？' });
});

test('secret-like and overlong candidates are removed without modifying the answer', () => {
  for (const text of ['password=demo', 'Bearer example', '令牌在配置里', 'sk-1234567890',
    'https://u:p@example.test/', 'a'.repeat(241), 'left\u202eright', '<<<HOST_NOTES']) {
    assert.equal(safeLesson(text), false);
    assert.deepEqual(splitLesson('result\n[MeTerm lesson] ' + text), { answer: 'result' });
  }
  assert.equal(safeLesson('foo\nbar'), false);
  assert.equal(safeLesson('Nginx → verify with nginx -t'), true);
});

test('fragmented streams hide drafts from the partial transcript and preserve ordinary brackets', () => {
  const answer = 'first\n[other]\nsecond';
  const wire = answer + '\n[MeTerm lesson] proposal';
  for (let index = 0; index < wire.length; index++) {
    let output = '';
    const push = streamAnswer(s => { output += s; });
    push(wire.slice(0, index));
    push(wire.slice(index));
    assert.equal(output, answer);
  }
});

test('confirmed lessons have experience category, reject duplicates and respect snapshot revisions', () => {
  const key = 'web:22';
  const empty = memorySnapshot(key);
  updateMemory(key, { kind: 'experience', text: 'Reload after checking' }, empty.revision);
  const fact = memorySnapshot(key).facts[0];
  assert.equal(fact.category, 'experience');
  assert.equal(fact.origin, 'agent');
  assert.throws(() => updateMemory(key, { kind: 'experience', text: '- Reload after checking' }), /duplicate/);
  assert.throws(() => updateMemory(key, { kind: 'experience', text: 'another' }, empty.revision), /stale/);
  assert.equal(getHostNotes('local'), '');
  assert.equal(suggestionsEnabled(), true);
  store.set(EXPERIENCE_SETTING, 'off');
  assert.equal(suggestionsEnabled(), false);
});

test('agent completion delivers the draft separately from the answer without writing memory', async () => {
  const { runAgentWithCallbacks } = await import('../src/ai-agent-runner.ts');
  const draft = { key: 'db:22', sessionId: 'session', text: 'Check service logs' };
  const agent = { async *run() {
    yield { type: 'assistant_message', content: 'Done' };
    yield { type: 'complete', text: 'Done', experience: draft };
  } };
  const completed: unknown[] = [];
  const handle = runAgentWithCallbacks(agent as any, 'check', 'session', {
    onToken: () => {}, onError: err => assert.fail(err),
    onComplete: (answer, experience) => completed.push({ answer, experience }),
  });
  await handle.done;
  assert.deepEqual(completed, [{ answer: 'Done', experience: draft }]);
  assert.equal(getHostNotes('db:22'), '');
});
