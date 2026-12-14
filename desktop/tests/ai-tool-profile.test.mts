import test from 'node:test';
import assert from 'node:assert/strict';
import { requestProfile, profileAllows, followUpProfile } from '../src/ai-tool-profile.ts';
import { examples, expandSkill } from '../src/ai-skills.ts';

test('standalone English and Chinese requests use focused sets, mixed requests keep the full set', () => {
  for (const text of ['什么是 SSH？', 'Nginx 是什么', 'Explain TLS', 'What is a VPN?']) {
    assert.equal(requestProfile(text), 'explain', text);
  }
  for (const text of ['查看 /etc/hosts', 'read C:\\work\\notes.txt', 'show ./config.json']) {
    assert.equal(requestProfile(text), 'files', text);
  }
  for (const text of ['只读检查磁盘', 'read-only check disk usage', expandSkill(examples(true)[0].body, new Map()), examples(false)[0].body]) {
    assert.equal(requestProfile(text), 'inspect', text);
  }
  for (const text of ['继续', '解释一下这个报错', 'explain this', '查看 /etc/hosts 然后修改', '只读检查并重启服务',
    'Read ./notes and upload it', 'what is SSH?\nrun tests', '修改 ./example', '']) {
    assert.equal(requestProfile(text), 'full', text);
  }
});

test('profiles narrow registered tools and exclude write tools from inspection', () => {
  for (const profile of ['files', 'inspect', 'explain', 'plan'] as const) {
    for (const tool of ['edit_file', 'write_file', 'press_keys', 'type_text', 'upload_file', 'save_host_note', 'unknown']) {
      assert.equal(profileAllows(profile, tool), false);
      assert.equal(profileAllows('full', tool), true);
    }
  }
  assert.equal(profileAllows('explain', 'command_help'), true);
  assert.equal(profileAllows('explain', 'read_file'), false);
  assert.equal(profileAllows('files', 'read_file'), true);
  assert.equal(profileAllows('files', 'run_command'), false);
  assert.equal(profileAllows('inspect', 'run_command'), true);
  assert.equal(profileAllows('inspect', 'watch_terminal'), true);
  assert.equal(profileAllows('plan', 'todo_write'), true);
  assert.equal(profileAllows('plan', 'read_file', { isConcurrencySafe: true }), true);
  assert.equal(profileAllows('plan', 'run_command', { isConcurrencySafe: false }), false);
});

test('follow-ups can expand a task without overriding plan mode', () => {
  for (const profile of ['files', 'inspect', 'explain', 'full'] as const) assert.equal(followUpProfile(profile), 'full');
  assert.equal(followUpProfile('plan'), 'plan');
});
