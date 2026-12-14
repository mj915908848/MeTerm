import test from 'node:test';
import assert from 'node:assert/strict';
import { RunStats, loadRuns, clearRuns, runLimit, summarizeRuns } from '../src/ai-run-stats.ts';
import { ToolRunGuard } from '../src/ai-tool-guard.ts';

let value: string | null = null;
const storage = {
  setItem(_: string, s: string) { value = s; },
  getItem() { return value; },
  removeItem() { value = null; },
};
test.beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  clearRuns();
});

function request(stats: RunStats, model = 'test-model', report = true) {
  const usage = { input: 15, output: 3, cachedInput: 5, requests: 1 };
  const provider = stats.track({
    validateConfig: async () => ({ ok: true }),
    chat(messages, cb) {
      assert.equal(messages[0].content, 'sensitive prompt');
      cb.onComplete('sensitive answer', undefined, 'private reasoning', report ? { usage } : undefined);
    },
  }, model);
  provider.chat([{ role: 'user', content: 'sensitive prompt' }], {
    onToken() {}, onError: assert.fail, onComplete: text => assert.equal(text, 'sensitive answer'),
  });
}

test('counts retries without reported usage and persists one content-free summary', () => {
  const stats = new RunStats();
  request(stats);
  request(stats, 'test-model', false);
  const bad = stats.track({ chat() { throw new Error('secret network error'); }, validateConfig: async () => ({ ok: true }) }, 'test-model');
  assert.throws(() => bad.chat([], {} as any));
  stats.save('error');
  stats.save('complete');
  const [r] = loadRuns();
  assert.equal(loadRuns().length, 1);
  assert.equal(r.finish, 'error');
  assert.deepEqual([r.requests, r.reported, r.input, r.output], [3, 1, 15, 3]);
  assert.doesNotMatch(value!, /private|sensitive|secret/);
});

test('shared reads count once and blocked repeats do not inflate execution counts', async () => {
  const stats = new RunStats();
  request(stats);
  const guard = new ToolRunGuard(stats);
  const run = (name: string) => guard.execute({
    definition: { name, parameters: { properties: { path: { type: 'string' } }, required: ['path'] } },
    isConcurrencySafe: name === 'read_file', requiresConfirm: () => true,
    execute: async () => 'sensitive file contents',
  } as any, { path: '/private/location' }, {} as any, 'private-session', 1);
  await Promise.all([run('read_file'), run('read_file')]);
  await run('edit_file');
  await run('edit_file');
  stats.save('complete');
  const { tools } = loadRuns()[0];
  assert.equal(tools.read_file.calls, 1);
  assert.equal(tools.edit_file.calls, 1);
  assert.equal(tools.edit_file.blocked, 1);
  assert.doesNotMatch(value!, /private|sensitive/);
});

test('model and tool totals distinguish timeouts, waiting, and completion', () => {
  for (const model of ['a', 'a', 'b']) {
    const s = new RunStats();
    request(s, model);
    s.tool('run_command', 'success', 50);
    s.tool('run_command', 'timeout', 100);
    s.tool('run_command', 'waiting', 10);
    s.tool('run_command', 'blocked', 0);
    s.save(model === 'a' ? 'complete' : 'limit');
  }
  const { tools, models } = summarizeRuns(loadRuns());
  assert.deepEqual(tools.get('run_command'), { calls: 9, success: 3, failed: 3, ms: 480, blocked: 3 });
  assert.equal(models.get('a')?.tokens, 36);
  assert.equal(models.get('b')?.complete, 0);
});

test('bounded local retention, invalid entries, clearing and storage failures', () => {
  value = '[null,{"tools":"bad"}]';
  assert.deepEqual(loadRuns(), []);
  for (let i = 0; i <= runLimit; i++) {
    const stats = new RunStats();
    request(stats, 'model' + i);
    stats.save('cancelled');
  }
  assert.equal(loadRuns().length, runLimit);
  assert.equal(loadRuns()[0].model, 'model' + runLimit);
  clearRuns();
  assert.deepEqual(loadRuns(), []);
  value = 'invalid JSON';
  const stats = new RunStats();
  request(stats);
  assert.doesNotThrow(() => stats.save('error'));
});
