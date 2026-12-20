import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { icon, getFileIcon } from '../src/icons.ts';

test('the connection list uses the shared sort symbol at 14px', () => {
  const read = (name: string) => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
  assert.match(read('home-connection-manager.ts'), /iconButton\(icon\('sort'/);
  const rule = read('styles/home-connection-manager.css').match(/\.hcm-sort-btn svg\s*\{([^}]*)\}/);
  assert.match(rule![1], /width:\s*14px/);
  assert.match(rule![1], /height:\s*14px/);
  assert.equal(icon('sort').match(/<path /g)?.length, 3);
});

test('navigation, file types and session controls share one monochrome grid', () => {
  for (const svg of [icon('sort'), icon('ssh'), icon('settings'), icon('ai'), getFileIcon('a.ts', false),
    getFileIcon('images', true), getFileIcon('x.svg', false), getFileIcon('__proto__', false)]) {
    assert.match(svg, /viewBox="0 0 24 24"/);
    assert.match(svg, /stroke="currentColor"/);
    assert.match(svg, /stroke-linecap="round"/);
    assert.doesNotMatch(svg, /#[a-f0-9]{6}/i);
  }
  assert.match(getFileIcon('folder', true, true), /icon-symlink-badge/);
});
