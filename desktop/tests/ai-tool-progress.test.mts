import test from 'node:test';
import assert from 'node:assert/strict';
import { stepResult, summarizeSteps, type Step } from '../src/ai-tool-progress.ts';

test('the active step and its pane stay visible while a previous issue is folded', () => {
  const batch: Step[] = [
    { name: '读取文件', status: 'failed' },
    { name: '运行命令', status: 'running', pane: 3 },
  ];
  const summary = summarizeSteps(batch, true);
  assert.equal(summary.tone, 'error');
  assert.match(summary.text, /共 2 步，1 步执行中 · 1 步需关注 · 窗格 3 · 运行命令/);
  batch[1].status = 'success';
  assert.match(summarizeSteps(batch, true).text, /失败 · 读取文件/);
});

test('a single failed command exposes the exit code but never raw output', () => {
  for (const flagged of [true, false]) {
    const step = stepResult('run_command', '[status: completed, exit: 17]\nprivate', flagged);
    const summary = summarizeSteps([{ name: 'Run Command', ...step }], false);
    assert.equal(summary.text, 'Failed · Exit 17 · Run Command');
    assert.equal(summary.tone, 'error');
  }
});

test('interrupted history, uncertain outcomes, conflicts and cancellations are not successes', () => {
  for (const [name, raw, status] of [
    ['read_file', null, 'interrupted'],
    ['run_command', '[status: completed]', 'unknown'],
    ['upload_file', 'CONFLICT: example.txt', 'conflict'],
    ['run_command', '[status: aborted]', 'cancelled'],
    ['run_command', '[status: waiting_input]', 'waiting'],
  ] as const) {
    const step = stepResult(name, raw, false);
    assert.equal(step.status, status);
    assert.equal(summarizeSteps([{ name, ...step }], true).tone, 'warning');
  }
  assert.equal(stepResult('run_command', '[status: timeout]', true).status, 'timeout');
  assert.equal(stepResult('read_file', 'provider error', true).status, 'failed');
});

test('only terminal outcomes interpret status headers and a successful group names the last tool', () => {
  const file = stepResult('read_file', '[status: timeout]', false);
  const command = stepResult('run_command', '[status: completed, exit: 0]', false);
  assert.deepEqual(summarizeSteps([{ name: 'Read', ...file }, { name: 'Run', ...command }], false),
    { text: 'Completed 2 steps · Run', tone: 'success' });
});
