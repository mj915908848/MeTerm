import { navigateSettings } from '../src/settings-navigation.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');

test('general settings create each switch exactly once, without staging containers', () => {
  const src = read('settings-general.ts');
  const ids = [...src.matchAll(/switchRow\('([\w-]+)'/g)].map(m => m[1]);
  assert.deepEqual(ids.sort(), [
    'auto-new-session-toggle', 'auto-open-ai-toggle', 'auto-restore-ai-history-toggle',
    'context-menu-toggle', 'enable-thumbnail-toggle', 'file-link-confirm-toggle',
    'ligatures-toggle', 'nerd-font-toggle', 'remember-drawer-layout', 'remember-window-size',
    'sharpness-toggle', 'terminal-notifications-toggle', 'vibrancy-toggle',
  ]);
  assert.doesNotMatch(src, /settings-checkbox-group|<input type="checkbox"/);
});

test('every general settings section is placed on a page', () => {
  const src = read('settings-general.ts');
  const layout = src.slice(src.indexOf('return ['));
  const sections = [...src.matchAll(/const (\w+Section) = document\.createElement\('div'\);/g)].map(m => m[1]);
  for (const name of sections) {
    assert.match(layout, new RegExp(`\\b${name}\\b`), `${name} is built but not placed`);
  }
});

test('settings window opens resizable at the sidebar size and remembers the active tab', () => {
  assert.match(read('view-manager.ts'), /width: 720,\s*height: 520,\s*resizable: true/);
  assert.match(read('settings-window.ts'), /\.settings-nav-item\.active/);
});

function navigationPanel() {
  const state = { tab: '', scrolls: 0, searching: false };
  const panel = {
    dataset: state,
    isConnected: true,
    classList: { contains: () => state.searching },
    querySelectorAll: () => ['appearance', 'connections', 'terminal'].map(tab => ({
      dataset: { tab }, click() { state.tab = tab; },
    })),
    querySelector: (selector: string) => selector === '#settings-files'
      ? { scrollIntoView() { state.scrolls++; } } : null,
  } as unknown as HTMLElement;
  return { panel, state };
}

test('old settings links activate existing categories and locate files after mount', async () => {
  const { panel, state } = navigationPanel();
  assert.equal(navigateSettings(panel, 'general'), true);
  assert.equal(state.tab, 'appearance');
  assert.equal(navigateSettings(panel, 'files'), true);
  assert.equal(state.tab, 'connections');
  assert.equal(state.scrolls, 0);
  await Promise.resolve();
  assert.equal(state.scrolls, 1);
  assert.equal(navigateSettings(panel, 'unknown'), false);
  assert.equal(state.tab, 'connections');
});

test('delayed file navigation never scrolls a newer category or a search result', async () => {
  const { panel, state } = navigationPanel();
  navigateSettings(panel, 'files');
  navigateSettings(panel, 'terminal');
  await Promise.resolve();
  assert.equal(state.scrolls, 0);
  navigateSettings(panel, 'files');
  state.searching = true;
  await Promise.resolve();
  assert.equal(state.scrolls, 0);
});
