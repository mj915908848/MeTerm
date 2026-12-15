import assert from 'node:assert/strict';
import test from 'node:test';

const memory = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => { memory.set(k, v); },
};
const notes = await import('../src/ai-host-notes.ts');

test('host key drops the user and lowercases; local panes share one key', () => {
  assert.equal(notes.hostNotesKey(true, 'root@Web-1.example.com:22'), 'web-1.example.com:22');
  assert.equal(notes.hostNotesKey(true, 'deploy@web-1.example.com:22'), 'web-1.example.com:22');
  assert.equal(notes.hostNotesKey(false, null), 'local');
  assert.equal(notes.hostNotesKey(true, ''), null);
});

test('notes are saved, appended as bullets, listed newest first and deleted when empty', () => {
  memory.clear();
  notes.setHostNotes('a:22', notes.appendedHostNotes('', 'app in /srv/app'), 1);
  notes.setHostNotes('a:22', notes.appendedHostNotes(notes.getHostNotes('a:22'), '* restart: systemctl restart app\n\n- logs in /var/log/app'), 2);
  notes.setHostNotes('b:22', '- nginx only', 3);
  assert.equal(notes.getHostNotes('a:22'), '- app in /srv/app\n- restart: systemctl restart app\n- logs in /var/log/app');
  assert.deepEqual(notes.listHostNotes().map((n) => n.key), ['b:22', 'a:22']);
  notes.setHostNotes('b:22', '  ');
  assert.deepEqual(notes.listHostNotes().map((n) => n.key), ['a:22']);
});

test('over-long notes are refused and corrupt storage reads as empty', () => {
  assert.throws(() => notes.setHostNotes('a:22', 'x'.repeat(notes.HOST_NOTES_MAX_CHARS + 1)), /limit/);
  memory.set('meterm-host-notes', '{not json');
  assert.deepEqual(notes.listHostNotes(), []);
});

test('legacy notes are read without writes and keep their original timestamp', () => {
  memory.clear();
  notes.setHostNotes('local', 'Service\n- Service\n/srv/Web\n/srv/web', 12);
  const raw = memory.get(notes.HOST_NOTES_STORAGE_KEY);
  const { facts } = notes.memorySnapshot('local');
  assert.equal(memory.get(notes.HOST_NOTES_STORAGE_KEY), raw);
  assert.deepEqual(facts.map(f => f.text), ['Service', '/srv/Web', '/srv/web']);
  assert.ok(facts.every(f => f.origin === 'legacy' && f.updatedAt === 12));
});

test('manual category, pins, source, and timestamps survive agent updates and other host saves', () => {
  memory.clear();
  const update = (change: Parameters<typeof notes.updateMemory>[1], now: number) =>
    notes.updateMemory('a:22', change, notes.memorySnapshot('a:22').revision, now);
  update({ kind: 'append', text: '- db\n- db' }, 1);
  update({ kind: 'add', text: 'db\n/etc/app', category: 'path' }, 2);
  update({ kind: 'pin', index: 1 }, 3);
  notes.setHostNotes('b:22', 'unrelated');
  assert.equal(notes.getHostNotes('a:22'), '/etc/app\n- db');
  update({ kind: 'replace', text: '- logs' }, 4);
  assert.deepEqual(notes.memorySnapshot('a:22').facts, [
    { text: '/etc/app', origin: 'user', pinned: true, category: 'path', updatedAt: 3 },
    { text: '- logs', origin: 'agent', pinned: false, category: 'general', updatedAt: 4 },
  ]);
  update({ kind: 'edit', index: 1, text: 'new', category: 'experience' }, 5);
  assert.equal(notes.memorySnapshot('a:22').facts[1].origin, 'user');
  update({ kind: 'delete', index: 0 }, 6);
  update({ kind: 'delete', index: 0 }, 7);
  assert.equal(notes.getHostNotesEntry('a:22'), null);
  assert.equal(notes.getHostNotes('b:22'), 'unrelated');
});

test('reject stale changes, duplicate edits, multiline edits and overflow without data loss', () => {
  memory.clear();
  const initial = notes.memorySnapshot('local');
  notes.updateMemory('local', { kind: 'append', text: 'abc\ndef' });
  assert.throws(() => notes.updateMemory('local', { kind: 'delete', index: 0 }, initial.revision), /stale/);
  for (const [text, error] of [['- def', 'duplicate'], ['q\nr', 'single'], ['x'.repeat(4000), 'limit']]) {
    assert.throws(() => notes.updateMemory('local', { kind: 'edit', text, index: 0, category: 'path' }), new RegExp(error));
  }
  assert.throws(() => notes.updateMemory('local', { kind: 'add', text: '* abc', category: 'service' }), /duplicate/);
  assert.equal(notes.getHostNotes('local'), 'abc\ndef');
});

test('corrupt stores are not overwritten and unrelated metadata cannot inject notes', () => {
  memory.set(notes.HOST_NOTES_STORAGE_KEY, '{bad');
  assert.throws(() => notes.updateMemory('local', { kind: 'append', text: 'test' }));
  assert.equal(memory.get(notes.HOST_NOTES_STORAGE_KEY), '{bad');
  memory.set(notes.HOST_NOTES_STORAGE_KEY, JSON.stringify({
    local: { notes: 'actual', updatedAt: 7, facts: [{ text: 'other' }, null] },
  }));
  assert.equal(notes.memorySnapshot('local').facts[0].text, 'actual');
});

test('agent replacement respects the version seen before approval and repeats do not change timestamps', () => {
  memory.clear();
  notes.updateMemory('local', { kind: 'append', text: 'first' }, undefined, 1);
  const { revision } = notes.memorySnapshot('local');
  notes.updateMemory('local', { kind: 'append', text: '- first' }, undefined, 2);
  assert.equal(notes.memorySnapshot('local').revision, revision);
  notes.updateMemory('local', { kind: 'add', category: 'general', text: 'new' }, revision, 3);
  assert.throws(() => notes.updateMemory('local', { kind: 'replace', text: 'rewrite' }, revision), /stale/);
  assert.equal(notes.getHostNotes('local'), 'first\nnew');
});

test('paused facts survive rewrites and edits without entering the next prompt', () => {
  memory.clear();
  const key = 'example:22';
  const visible = () => notes.agentNotes(notes.getHostNotesEntry(key));
  notes.setHostNotes(key, 'old path\nactive', 1);
  const before = notes.memorySnapshot(key);
  notes.updateMemory(key, { kind: 'pause', index: 0 }, before.revision, 2);
  assert.equal(visible(), 'active');
  assert.throws(() => notes.updateMemory(key, { kind: 'replace', text: 'new' }, before.revision), /stale/);
  notes.updateMemory(key, { kind: 'replace', text: '- old path\nnew' }, notes.memorySnapshot(key).revision, 3);
  assert.equal(visible(), 'new');
  assert.equal(notes.getHostNotes(key), 'old path\nnew');
  notes.updateMemory(key, { kind: 'edit', index: 0, category: 'path', text: 'edited' });
  notes.updateMemory(key, { kind: 'pause', index: 1 });
  assert.equal(visible(), '');
  notes.updateMemory(key, { kind: 'pause', index: 0 });
  assert.equal(visible(), 'edited');
  assert.equal(notes.memorySnapshot(key).facts[0].category, 'path');
});
