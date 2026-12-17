import test from 'node:test';
import assert from 'node:assert/strict';
import { recordPrompt } from '../src/terminal-command-block.ts';

test('command labels are bounded, ignore Agent turns and never take the command block marker', () => {
  const decorations: any[] = [];
  let line = 0;
  const terminal = {
    write: (_s: string, done: () => void) => done(),
    buffer: { active: { type: 'normal', baseY: 0, get cursorY() { return line; } } },
    registerMarker: (offset: number) => ({ line: line + offset, dispose() { this.line = -1; } }),
    registerDecoration: ({ marker }: any) => {
      decorations.push(marker);
      return { onRender() {} };
    },
  };
  const mt: any = { terminal, commandTracker: { latest: { command: 'pwd', durationMs: 5, exitCode: 0 } } };
  recordPrompt(mt, '', 0, false);
  line++;
  recordPrompt(mt, 'pwd', 0, true);
  assert.equal(decorations.length, 0);
  for (let n = 0; n < 65; n++) {
    line++;
    recordPrompt(mt, 'pwd', 0, false);
  }
  assert.equal(decorations.length, 65);
  assert.equal(decorations[0].line, -1);
  assert.equal(decorations[1].line, 2);
  assert.equal(decorations.at(-1).line, 65);
});
