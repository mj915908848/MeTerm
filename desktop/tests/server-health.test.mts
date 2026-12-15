import test from 'node:test';
import assert from 'node:assert/strict';
import { freshSample, healthSnapshot } from '../src/server-health.ts';
import { Monitor } from '../src/server-monitor.ts';

test('health includes metrics but excludes all free-form server values', () => {
  const monitor = new Monitor();
  monitor.received('processes', 9000);
  const snapshot = healthSnapshot({
    prevNetTimestamp: 10000, selectedNic: 'secret', netHistory: new Map(),
    sysInfo: { hostname: 'secret', cpu_usage: 'secret', disks: [{mount:'secret',total:500,used:450}] },
    processes: [{pid: 501, command: 'secret', user: 'secret', cpu: 33, mem: null}],
  } as any, monitor);
  assert.doesNotMatch(snapshot, /secret/);
  assert.match(snapshot, /501 33 \?/);
  assert.match(snapshot, /450\/500/);
});

test('review requires recent samples at each polling speed', () => {
  assert.equal(freshSample(0, 5000, 5000), false);
  assert.equal(freshSample(1000, 5000, 17000), false);
  assert.equal(freshSample(1000, 30000, 17000), true);
  assert.equal(freshSample(1000, 30000, 62000), false);
});
