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

test('legacy splits become independent tabs in tree order, with saved focus and no old IDs', () => {
  const data = raw(layout());
  assert.doesNotMatch(data, /old-|sessionId|broadcastInput/);
  const saved = decodeWorkspace(data)!;
  assert.deepEqual(saved.tabs.flatMap(targets), targets(layout()));
  assert.ok(saved.tabs.every(tab => tab.type === 'leaf' && tab.focused));
  assert.equal(saved.active, 1);
  const multiple = decodeWorkspace(JSON.stringify({ ...saved, tabs: [layout(), layout()], active: 1 }))!;
  assert.equal(multiple.active, 4);
  assert.equal(multiple.tabs.length, 6);
  assert.deepEqual(decodeWorkspace(JSON.stringify(multiple)), multiple);
});

test('invalid or oversized data cannot trigger restore', () => {
  for (const bad of ['', 'null', '{', raw(null), raw({ ...layout(), ratio: 1 }),
    raw({ ...layout(), direction: 'diagonal' }), raw({ ...layout(), children: [] }),
    raw(layout()).replace('"focused":true', '"focused":false'),
    raw(layout()).replace('"focused":false', '"focused":true'),
    raw(layout()).replace('"active":0', '"active":1'),
    raw(layout()).replace('"version":1', '"version":2'),
    raw(layout()).replace('"kind":"ssh"', '"kind":"unsupported"'),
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

test('each host gets its own tab in selection order without credentials', () => {
  for (const size of [1, 2, 3, 4, 5, 7, 64]) {
    const selected = hosts.slice(0, size);
    const item = workspaceFromHosts('  fleet  ', selected)!;
    assert.equal(item.name, 'fleet');
    assert.equal(item.active, 0);
    assert.equal(item.tabs.length, size);
    assert.ok(item.tabs.every(tab => tab.type === 'leaf' && tab.focused));
    assert.deepEqual(item.tabs.flatMap(targets), selected.map(({ name, host, username, port }) =>
      ({ kind: 'ssh', name, host, username, port, cwd: '' })));
    assert.doesNotMatch(JSON.stringify(item), /secret/);
  }
});

test('host workspace rejects empty, oversized or invalid selections as a unit', () => {
  assert.equal(workspaceFromHosts('fleet', []), null);
  assert.equal(workspaceFromHosts('fleet', hosts), null);
  assert.equal(workspaceFromHosts('fleet', [hosts[0], { ...hosts[1], port: 0 }]), null);
  assert.equal(workspaceFromHosts('  ', hosts.slice(0, 2)), null);
});
