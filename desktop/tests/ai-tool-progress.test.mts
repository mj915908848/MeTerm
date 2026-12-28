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

test('a final grep count of zero is neutral for live and restored command cards', () => {
  const command = 'touch /tmp/netplan-ok && systemctl stop netplan-rollback.timer && systemctl stop netplan-rollback.service 2>/dev/null; ls -l /tmp/netplan-ok; systemctl is-active netplan-rollback.timer; systemctl list-timers --all --no-pager | grep -c netplan-rollback';
  const raw = '[status: completed, exit: 1]\n-rw-r--r-- 1 root root 0 Dec 28 11:48 /tmp/netplan-ok\ninactive\n0';
  for (const flagged of [true, false]) {
    const step = { name: '运行命令', ...stepResult('run_command', raw, flagged, command) };
    const summary = summarizeSteps([{ name: '运行命令', status: 'success' }, step], true);
    assert.equal(summary.tone, 'neutral');
    assert.equal(summary.text, '共 2 步 · 末尾查询无匹配 · 退出码 1 · 前序状态未确认 · 运行命令');
    assert.match(summarizeSteps([step], false).text, /Final query found no matches · Exit 1 · Earlier commands unverified/);
    assert.equal(summarizeSteps([step, { name: 'other', status: 'failed' }], true).tone, 'error');
  }
});

test('only clear grep misses change presentation', () => {
  const header = '[pane: 2]\n[status: completed, elapsed: 1s, exit: 1]\n';
  const classify = (cmd: string, output: string) => stepResult('run_command', header + output, true, cmd).status;
  assert.equal(classify('grep foo file', ''), 'no_match');
  assert.equal(classify('grep --count foo file', '0\r\n'), 'no_match');
  for (const cmd of ['false', 'echo 0 && false', 'false && grep -c foo', 'echo "x | grep -c foo"', 'grep -c foo | false', 'false # grep -c foo']) {
    assert.equal(classify(cmd, '0'), 'failed', cmd);
  }
  assert.equal(classify('grep -c foo', '1'), 'failed');
  assert.equal(classify('grep foo file', 'permission denied'), 'failed');
  assert.equal(stepResult('run_command', '[status: completed, exit: 2]\n0', true, 'grep -c foo').status, 'failed');
});

test('grep handles real empty output and quoted patterns without hiding upstream errors', () => {
  const classify = (command: string, body: string) =>
    stepResult('run_command', '[status: completed, exit: 1]\n' + body, true, command).status;
  assert.equal(classify('grep needle file', '(no output captured)'), 'no_match');
  assert.equal(classify('grep -c "hello world" file', '0'), 'no_match');
  assert.equal(classify("grep -c 'a|b' file", '0'), 'no_match');
  assert.equal(classify('cat missing | grep -c foo', 'cat: missing: No such file or directory\n0'), 'failed');
  assert.equal(classify('date; cat missing | grep -c foo', 'Mon\ncat: missing: No such file or directory\n0'), 'failed');
  assert.equal(classify('false; grep -c x file', '0'), 'failed');
  assert.equal(classify('false | grep -c foo', '0'), 'failed');
  assert.equal(classify('grep -c "$(echo x)" file', '0'), 'failed');
  assert.equal(classify('echo "foo | grep -c test"', '0'), 'failed');
});
