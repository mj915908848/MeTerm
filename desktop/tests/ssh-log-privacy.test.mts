import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

test('SSH diagnostics log static messages or classified error codes only', () => {
  for (const file of ['commands/ssh', 'server/handlers', 'server/ssh_saved_session', 'server/terminal/ssh', 'server/terminal/ssh_transport']) {
    const source = readFileSync(new URL('../src-tauri/src/' + file + '.rs', import.meta.url), 'utf8');
    for (const [call] of source.matchAll(/eprintln!\(\s*"\[ssh(?:-saved)?\][\s\S]*?\);/g)) {
      assert.match(call.replaceAll('{code}', ''), /^eprintln!\(\s*"[^"{}]*"\s*\);$/, file);
    }
  }
});
