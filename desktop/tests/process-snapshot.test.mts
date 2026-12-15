import test from 'node:test';
import assert from 'node:assert/strict';
import { filterProcesses } from '../src/process-snapshot.ts';

const rows = [
  { pid: 202, command: 'db', user: 'alice', time: '-', cpu: null, mem: 30 },
  { pid: 301, command: 'Nginx', user: 'bob', time: '-', cpu: 90, mem: 5 },
  { pid: 423, command: 'db', user: 'root', time: '-', cpu: 0, mem: null },
];

test('search is case-insensitive and covers command, PID and user', () => {
  for (const q of [' NGINX ', '301', 'Bob']) assert.deepEqual(filterProcesses(rows, q, undefined, true), [rows[1]]);
  assert.deepEqual(filterProcesses(rows, 'none', 'mem', true), []);
});

test('unknown metrics stay last in both directions and original order survives sorting', () => {
  assert.deepEqual(filterProcesses(rows, '', 'cpu', true).map(p => p.pid), [301,423,202]);
  assert.deepEqual(filterProcesses(rows, '', 'cpu', false).map(p => p.pid), [423,301,202]);
  assert.deepEqual(filterProcesses(rows, '', 'mem', true).map(p => p.pid), [202,301,423]);
  assert.deepEqual(rows.map(p => p.pid), [202,301,423]);
});
