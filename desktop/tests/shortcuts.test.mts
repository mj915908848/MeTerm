import assert from 'node:assert/strict';
import test from 'node:test';
import { actionIds, bindings, conflict, defaults, resolveShortcut, shortcutLabel } from '../src/shortcuts.ts';

for (const mac of [true, false]) {
  const platform = mac ? 'macOS' : 'Windows';
  const event = { key: 'J', shiftKey: true, ctrlKey: !mac, metaKey: mac, altKey: false };
  test(platform + ' default shortcuts are distinct and all actions can be reassigned', () => {
    const base = defaults(mac);
    assert.equal(new Set(Object.values(base)).size, actionIds.length);
    for (const id of actionIds) {
      const patch = { [id]: 'Shift+J' };
      assert.equal(conflict(base, id, 'Shift+J', mac), undefined);
      assert.equal(resolveShortcut(event, patch, mac), id);
      assert.equal(shortcutLabel(id, patch, mac), mac ? '⌘⇧J' : 'Ctrl+Shift+J');
      assert.equal(resolveShortcut({ ...event, altKey: true }, patch, mac), undefined);
      assert.equal(resolveShortcut({ ...event, ctrlKey: true, metaKey: true }, patch, mac), undefined);
    }
  });
  test(platform + ' rejects conflicts and protected combinations, including on individual reset', () => {
    const base = defaults(mac);
    assert.equal(conflict(base, 'search', base.workspaces, mac), 'workspaces');
    for (const value of ['T', 'N', 'Q', 'C', 'V', 'Shift+Z', 'Shift+C', 'Shift+V', 'Shift+1', '', 'Alt+X']) {
      assert.equal(conflict(base, 'search', value, mac), 'reserved');
    }
    const moved = bindings({ search: 'Shift+J', find: base.search }, mac);
    assert.equal(conflict(moved, 'search', base.search, mac), 'find');
    assert.deepEqual(bindings({ search: base.find }, mac), base);
    assert.deepEqual(bindings({ search: 'not a shortcut' }, mac), base);
    assert.deepEqual(bindings({}, mac), base);
  });
}
test('Windows never permits a new plain Ctrl letter over shell input', () => {
  assert.equal(conflict(defaults(false), 'search', 'J', false), 'reserved');
  assert.equal(conflict(defaults(true), 'search', 'J', true), undefined);
});

test('duplicate session replaces split actions without capturing Windows Ctrl+D', () => {
  const key = { key: 'd', shiftKey: false, metaKey: false, ctrlKey: true, altKey: false };
  assert.equal(resolveShortcut(key, undefined, false), undefined);
  assert.equal(resolveShortcut({ ...key, shiftKey: true }, undefined, false), 'duplicate');
  assert.equal(resolveShortcut({ ...key, ctrlKey: false, metaKey: true }, undefined, true), 'duplicate');
  assert.deepEqual(bindings(JSON.parse('{"horizontal":"Shift+M","vertical":"Shift+L"}'), true), defaults(true));
});
