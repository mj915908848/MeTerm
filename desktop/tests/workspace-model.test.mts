import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  captureLayout, workspaceFromHosts, decodeWorkspace, directoryCommand, prepareTab, targets, validDirectory,
  type Layout, type Target,
} from '../src/workspace-model.ts';

function layout(): Layout {
  return captureLayout({
    type: 'branch', id: 'old-branch', ratio: 0.32, direction: 'horizontal',
    children: [
      { type: 'leaf', id: 'a', sessionId: 'old-a' },
      { type: 'branch', id: 'nested', ratio: 0.64, direction: 'vertical', children: [
        { type: 'leaf', id: 'b', sessionId: 'old-b' },
        { type: 'leaf', id: 'c', sessionId: 'old-c' },
      ] },
    ],
  }, 'b', id => id === 'old-b'
    ? { kind: 'ssh', name: 'dev', host: 'example.test', port: 22, username: 'alice', cwd: '/project' }
    : { kind: 'local', cwd: '/tmp' });
}

const raw = (tab: unknown) => JSON.stringify({ version: 1, name: 'dev', active: 0, tabs: [tab] });
let sequence = 0;
const next = () => String(++sequence);

test('layout preserves nested splits and focus without old IDs or broadcast state', async () => {
  const data = raw(layout());
  assert.doesNotMatch(data, /old-|sessionId|broadcastInput/);
  const saved = decodeWorkspace(data)!;
  const tab = await prepareTab(saved.tabs[0], next, async () => next(), () => {}, () => assert.fail());
  assert.equal(tab.broadcastInput, undefined);
  assert.equal(tab.paneNumbers.get(tab.focusedPaneId), 2);
  assert.equal(tab.paneCounterNext, 4);
  const panes = targets(saved.tabs[0]);
  assert.deepEqual(captureLayout(tab.splitRoot, tab.focusedPaneId, () => panes.shift()!), saved.tabs[0]);
});

test('invalid or oversized data cannot trigger restore', () => {
  for (const bad of ['', 'null', '{', raw(null), raw({ ...layout(), ratio: 1 }),
    raw({ ...layout(), direction: 'diagonal' }), raw({ ...layout(), children: [] }),
    raw(layout()).replace('"focused":true', '"focused":false'),
    raw(layout()).replace('"focused":false', '"focused":true'),
    raw(layout()).replace('"active":0', '"active":1'),
    raw(layout()).replace('"version":1', '"version":2'),
    raw(layout()).replace('"port":22', '"port":-1'),
    JSON.stringify({version: 1, name: 'big', active: 0, tabs: Array(22).fill(layout())}),
  ]) assert.equal(decodeWorkspace(bad), null);
});

test('only absolute directories and supported shell types can generate a directory change', () => {
  assert.ok(validDirectory('C:\\Users\\me'));
  assert.equal(directoryCommand('/a b', 'zsh'), " builtin cd -- '/a b'");
  assert.equal(directoryCommand("/a'b", 'bash'), " builtin cd -- '/a'\\''b'");
  for (const bad of ['.', '~', '', '/tmp\nnext', '/tmp\x1b', '/tmp\r', 'C:\\tmp'])
    assert.equal(directoryCommand(bad, 'bash'), null);
  for (const shell of ['powershell', 'fish', null]) assert.equal(directoryCommand('/tmp', shell), null);
});

test('failed connection releases the other panes in that tab without mounting', async () => {
  const released: string[] = [];
  const connect = async (p: Target) => {
    if (p.kind === 'ssh') throw new Error('offline');
    return 'first';
  };
  await assert.rejects(prepareTab(layout(), next, connect, () => assert.fail(), id => released.push(id)), /offline/);
  assert.deepEqual(released, ['first']);
});

test('mount failure releases every newly created session exactly once', async () => {
  const ids: string[] = [];
  const released: string[] = [];
  await assert.rejects(prepareTab(layout(), next, async () => {
    const id = next();
    ids.push(id);
    return id;
  }, () => { throw new Error('mount'); }, id => released.push(id)), /mount/);
  assert.equal(ids.length, 3);
  assert.deepEqual(released, ids);
});

const hosts = Array.from({ length: 65 }, (_, i) => ({
  name: 'node-' + i, host: 'server', username: 'admin', port: 22 + i,
  password: 'secret', privateKey: 'secret', proxyPassword: 'secret', cwd: '/secret',
}));

test('host layouts keep selection order and one focused pane per tab, even on partial pages', () => {
  for (const [mode, perTab] of [['tabs', 1], ['pairs', 2], ['grid', 4]] as const) {
    for (const size of [2, 3, 4, 5, 7, 64]) {
      const selected = hosts.slice(0, size);
      const item = workspaceFromHosts('  fleet  ', selected, mode)!;
      assert.equal(item.name, 'fleet');
      assert.equal(item.active, 0);
      assert.equal(item.tabs.length, Math.ceil(size / perTab));
      assert.deepEqual(item.tabs.flatMap(targets), selected.map(({ name, host, username, port }) =>
        ({ kind: 'ssh', name, host, username, port, cwd: '' })));
      assert.doesNotMatch(JSON.stringify(item), /secret/);
      for (let tab of item.tabs) {
        while (tab.type === 'branch') tab = tab.children[0];
        assert.equal(tab.focused, true);
      }
    }
  }
});

test('grid places two left/right pairs above one another', () => {
  const grid = workspaceFromHosts('fleet', hosts.slice(0, 4), 'grid')!.tabs[0];
  assert.ok(grid.type === 'branch' && grid.direction === 'vertical');
  assert.ok(grid.children.every(row => row.type === 'branch' && row.direction === 'horizontal'));
});

test('host workspace rejects empty, oversized or invalid selections as a unit', () => {
  assert.equal(workspaceFromHosts('fleet', [], 'tabs'), null);
  assert.equal(workspaceFromHosts('fleet', hosts, 'grid'), null);
  assert.equal(workspaceFromHosts('fleet', [hosts[0], { ...hosts[1], port: 0 }], 'pairs'), null);
  assert.equal(workspaceFromHosts('  ', hosts.slice(0, 2), 'pairs'), null);
});
