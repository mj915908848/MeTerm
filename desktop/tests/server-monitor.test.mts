import test from 'node:test';
import assert from 'node:assert/strict';
import { appendPoint, monitorFor, trend } from '../src/server-monitor.ts';

test('one outstanding request per session and type with timeout recovery', () => {
  const session = {};
  const m = monitorFor(session);
  assert.equal(m.request('sysinfo', 0), true);
  assert.equal(monitorFor(session).request('sysinfo', 2000), false);
  assert.equal(m.request('processes', 2000), true);
  assert.equal(monitorFor({}).request('sysinfo', 2000), true);
  m.received('sysinfo', 3000);
  assert.equal(m.request('sysinfo', 3100), true);
  assert.equal(m.request('processes', 4000), false);
  assert.equal(m.request('processes', 17000), true);
});

test('history is bounded to five minutes and breaks around missing data', () => {
  const samples = monitorFor({}).samples;
  for (let ts = 0; ts <= 320000; ts += 2000) appendPoint(samples, {ts, cpu: 50});
  assert.equal(samples.length, 151);
  appendPoint(samples, {ts: 375000, cpu: 100});
  appendPoint(samples, {ts: 405000, cpu: 0});
  assert.match(trend(samples, p => p.cpu, 100), /M90.00,1.00L100.00,21.00$/);
  appendPoint(samples, {ts: 406000});
  appendPoint(samples, {ts: 408000, cpu: 50});
  assert.match(trend(samples, p => p.cpu, 100), /M100.00,11.00$/);
});
