import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorSaveState } from '../src/editor-save-state.ts';
import { changedLines, MAX_PREVIEW_CHARS } from '../src/editor-diff.ts';

function state() {
  return new EditorSaveState<string>('initial', (a, b) => a === b);
}

test('a completed write acknowledges only its submitted version', () => {
  const s = state();
  assert.equal(s.request('A'), true);
  assert.equal(s.finish(true), undefined);
  assert.equal(s.dirty('B'), true);
  assert.equal(s.dirty('A'), false);
});

test('undo during a pending save must still prompt on close', () => {
  const s = state();
  s.request('A');
  assert.equal(s.dirty('initial'), true);
  s.finish(true);
  assert.equal(s.dirty('initial'), true);
});

test('keep only the latest explicit queued save, never later typing', () => {
  const s = state();
  s.request('A');
  assert.equal(s.request('B'), false);
  assert.equal(s.request('C'), false);
  assert.equal(s.finish(true), 'C');
  assert.equal(s.saved, 'A');
  assert.equal(s.dirty('A'), true);
  assert.equal(s.finish(true), undefined);
  assert.equal(s.saved, 'C');
  assert.equal(s.dirty('D'), true);
});

test('returning to the pending version cancels redundant queued writes', () => {
  const s = state();
  s.request('A');
  s.request('B');
  s.request('A');
  assert.equal(s.finish(true), undefined);
  assert.equal(s.dirty('A'), false);
});

test('failure cancels queued writes, keeps baseline and permits explicit retry', () => {
  const s = state();
  s.request('A');
  s.request('B');
  assert.equal(s.finish(false), undefined);
  s.finish(true);
  assert.equal(s.saved, 'initial');
  assert.equal(s.dirty('B'), true);
  assert.equal(s.request('B'), true);
  s.finish(true);
  assert.equal(s.dirty('B'), false);
});

test('diff preserves unchanged lines between separate edits and original line numbers', () => {
  assert.deepEqual(changedLines('a\nb\nc\nd\ne', 'a\nc\nx\nd\ne'), [
    { kind: '-', line: 2, text: 'b' }, { kind: '+', line: 3, text: 'x' },
  ]);
});

test('diff handles empty documents, trailing newline and markup as plain text', () => {
  assert.deepEqual(changedLines('', ''), []);
  assert.deepEqual(changedLines('', '<p>中文</p>'), [{ kind: '+', line: 1, text: '<p>中文</p>' }]);
  assert.deepEqual(changedLines('a\n', 'a'), [{ kind: '-', line: 2, text: '' }]);
});

test('diff bounds computation and output for large changes', () => {
  assert.equal(changedLines('x'.repeat(MAX_PREVIEW_CHARS + 1), ''), null);
  assert.equal(changedLines('x\n'.repeat(1600), 'y\n'.repeat(1600)), null);
  assert.equal(changedLines('', 'x\n'.repeat(2001)), null);
});
