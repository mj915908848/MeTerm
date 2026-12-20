import test from 'node:test';
import assert from 'node:assert/strict';
import { claimConversation } from '../src/ai-conversation-owner.ts';

// Separate clients share only an exclusive-lock manager and BroadcastChannel.
function locks() {
  const held = new Set<string>();
  return { async request(name: string, options: any, fn: (lock: unknown) => Promise<void>) {
    assert.equal(options.ifAvailable, true);
    if (held.has(name)) return fn(null);
    held.add(name);
    try { await fn({ name }); } finally { held.delete(name); }
  }} as unknown as LockManager;
}
test('simultaneous history opens focus the owner; release permits reopening', async () => {
  const shared = locks();
  let count = 0;
  const focus = async () => { count++; return true; };
  const a = claimConversation('shared', focus, true, shared);
  const b = claimConversation('shared', focus, true, shared);
  const [one, two] = await Promise.all([a, b]);
  assert.equal(typeof one, 'function');
  assert.equal(two, 'focused');
  assert.equal(count, 1);
  assert.equal(await claimConversation('shared', focus, false, shared), 'busy');
  assert.equal(count, 1);
  const other = await claimConversation('other', focus, true, shared);
  assert.ok(typeof other === 'function');
  await other();
  assert.ok(typeof one === 'function');
  await one();
  const reopened = await claimConversation('shared', focus, true, shared);
  assert.ok(typeof reopened === 'function');
  await reopened();
});
test('missing or failed focus acknowledgement never grants a second writer', async () => {
  const shared = locks();
  const release = await claimConversation('failed', async () => false, true, shared);
  assert.ok(typeof release === 'function');
  assert.equal(await claimConversation('failed', async () => true, true, shared), 'busy');
  await release();
  assert.equal(await claimConversation('locked', async () => true, true, {request: () => Promise.reject()} as any), 'busy');
});
