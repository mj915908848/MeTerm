import test from 'node:test';
import assert from 'node:assert/strict';
import { installSession, sessionCallbacks } from '../src/session-lifecycle.ts';

test('closing a tab during connect releases the late native session without installing it', () => {
  const released: string[] = [];
  assert.equal(installSession(undefined, 'pending-ssh', 'late', () => assert.fail(), id => released.push(id)), false);
  assert.deepEqual(released, ['late']);
});

test('initial attach never sends a native delete for a placeholder', () => {
  const pane = { sessionId: 'pending-js' };
  assert.equal(installSession(pane, pane.sessionId, 'asset', () => {
    assert.equal(pane.sessionId, 'asset');
  }, () => assert.fail()), true);
});

test('only the first reconnect can replace the original session', () => {
  const pane = { sessionId: 'old' };
  const events: string[] = [];
  const release = (id: string) => events.push('release ' + id);
  assert.equal(installSession(pane, 'old', 'first', () => events.push('attached'), release), true);
  assert.equal(installSession(pane, 'old', 'second', () => assert.fail(), release), false);
  assert.equal(pane.sessionId, 'first');
  assert.deepEqual(events, ['attached', 'release old', 'release second']);
});

test('failed terminal setup restores the old pane and releases only the incomplete session', () => {
  const pane = { sessionId: 'old' };
  const released: string[] = [];
  assert.throws(() => installSession(pane, 'old', 'new', () => {
    throw new Error('drawer failed');
  }, id => released.push(id)), /drawer failed/);
  assert.equal(pane.sessionId, 'old');
  assert.deepEqual(released, ['new']);
});

test('background pane disconnect offers reconnect without replacing focused status or title', () => {
  const events: string[] = [];
  const callbacks = sessionCallbacks(() => ({ tabId: 'tab', focused: false }),
    () => assert.fail(), () => assert.fail(), id => events.push(id));
  callbacks.status('connected');
  callbacks.title('background');
  callbacks.status('disconnected');
  assert.deepEqual(events, ['tab']);
});

test('callbacks follow extracted panes and ignore stale events after removal', () => {
  let owner: { tabId: string; focused: boolean } | null = { tabId: 'old', focused: true };
  const events: string[] = [];
  const callbacks = sessionCallbacks(() => owner,
    (tab, status) => events.push(tab + ' ' + status),
    (tab, title) => events.push(tab + ' ' + title),
    tab => events.push(tab + ' reconnect'));
  callbacks.status('connecting');
  owner = { tabId: 'new', focused: true };
  callbacks.title('');
  callbacks.title('shell');
  callbacks.status('ended');
  owner = null;
  callbacks.status('notfound');
  callbacks.title('stale');
  assert.deepEqual(events, ['old connecting', 'new shell', 'new ended', 'new reconnect']);
});
