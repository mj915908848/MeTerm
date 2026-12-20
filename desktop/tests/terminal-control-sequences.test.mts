import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMouseModeRestoreSeq, isTerminalAutoResponse } from '../src/terminal-control-sequences.ts';

test('filter xterm reports while forwarding typing, arrows and bracketed paste', () => {
  for (const report of ['\x1b[?1;2c', '\x1b[4;5R', '\x1b[?1016;2$y', '\x1b]10;rgb:ff/ff/ff\x07']) {
    assert.equal(isTerminalAutoResponse(report), true);
  }
  for (const input of ['cat', '\r', '\x1b[A', '\x1b[200~cat\x1b[201~']) {
    assert.equal(isTerminalAutoResponse(input), false);
  }
});

test('restore mouse encoding only when a tracking protocol was active', () => {
  assert.equal(buildMouseModeRestoreSeq('NONE', 'SGR'), '');
  assert.equal(buildMouseModeRestoreSeq('X10', 'DEFAULT'), '\x1b[?9h');
  assert.equal(buildMouseModeRestoreSeq('DRAG', 'SGR'), '\x1b[?1002h\x1b[?1006h');
  assert.equal(buildMouseModeRestoreSeq('ANY', 'SGR_PIXELS'), '\x1b[?1003h\x1b[?1016h');
});
