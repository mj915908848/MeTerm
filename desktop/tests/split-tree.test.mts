import test from 'node:test';
import assert from 'node:assert/strict';
import {
  type BranchNode, type LeafNode, countLeaves, findLeafById, findLeafBySessionId,
  getAllLeaves, getFirstLeaf, movePaneAdjacent, removeLeaf, swapLeafSessions, updateRatio,
} from '../src/split-tree.ts';

function layout(): BranchNode {
  const leaf = (id: string): LeafNode => ({ type: 'leaf', id, sessionId: 'ssh-' + id });
  return {
    type: 'branch', id: 'root', direction: 'horizontal', ratio: 0.4,
    children: [leaf('a'), {
      type: 'branch', id: 'right', direction: 'vertical', ratio: 0.7,
      children: [leaf('b'), leaf('c')],
    }],
  };
}

test('moving a pane across a nested split preserves every session and its pane id', () => {
  for (const before of [true, false]) {
    const root = layout();
    const moved = movePaneAdjacent(root, 'c', 'a', 'vertical', before);
    assert.equal(moved.type, 'branch');
    assert.equal(moved.ratio, 0.4);
    assert.equal(countLeaves(moved), 3);
    assert.deepEqual(getAllLeaves(moved).map(l => l.id), before ? ['c', 'a', 'b'] : ['a', 'c', 'b']);
    for (const leaf of getAllLeaves(root)) assert.deepEqual(findLeafBySessionId(moved, leaf.sessionId), leaf);
    const branch = moved.children[0];
    assert.equal(branch.type, 'branch');
    assert.equal(branch.direction, 'vertical');
    assert.equal(branch.ratio, 0.5);
    assert.deepEqual(root, layout());
  }
});

test('stale drag targets cannot remove a session or change the tree', () => {
  const root = layout();
  for (const [source, target] of [['gone', 'a'], ['a', 'gone'], ['b', 'b']]) {
    assert.equal(movePaneAdjacent(root, source, target, 'horizontal', true), root);
  }
  assert.equal(swapLeafSessions(root, 'gone', 'b'), root);
  assert.deepEqual(root, layout());
});

test('swapping sessions, resizing and collapsing a branch leave the other pane intact', () => {
  const root = layout();
  const swapped = swapLeafSessions(root, 'a', 'c');
  assert.equal(getFirstLeaf(swapped).sessionId, 'ssh-c');
  assert.equal(findLeafById(swapped, 'c')?.sessionId, 'ssh-a');
  const resized = updateRatio(swapped, 'right', 0.3);
  assert.equal(resized.type, 'branch');
  assert.equal(resized.ratio, 0.4);
  assert.equal(resized.children[1].type, 'branch');
  assert.equal(resized.children[1].ratio, 0.3);
  const pair = removeLeaf(resized, 'b');
  assert.ok(pair);
  assert.deepEqual(getAllLeaves(pair).map(l => l.sessionId), ['ssh-c', 'ssh-a']);
  const last = removeLeaf(pair, 'a');
  assert.deepEqual(last, { type: 'leaf', id: 'c', sessionId: 'ssh-a' });
  assert.equal(removeLeaf(last!, 'c'), null);
  assert.deepEqual(root, layout());
});
