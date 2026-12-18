// Pane identities and layout operations are independent of the DOM and live terminals.

export type SplitDirection = 'horizontal' | 'vertical';

export interface LeafNode {
  type: 'leaf';
  id: string;        // pane unique ID, e.g. 'pane-abc123'
  sessionId: string;  // backend session ID
}

export interface BranchNode {
  type: 'branch';
  id: string;
  direction: SplitDirection;  // horizontal=left/right, vertical=top/bottom
  ratio: number;              // 0~1, first child proportion
  children: [SplitNode, SplitNode];
}

export type SplitNode = LeafNode | BranchNode;

// ============================================================================
// Pure utility functions
// ============================================================================

let paneCounter = 0;

export function generatePaneId(): string {
  paneCounter += 1;
  return `pane-${Date.now().toString(36)}-${paneCounter}`;
}

export function countLeaves(node: SplitNode): number {
  if (node.type === 'leaf') return 1;
  return countLeaves(node.children[0]) + countLeaves(node.children[1]);
}

export function findLeafById(node: SplitNode, paneId: string): LeafNode | null {
  if (node.type === 'leaf') return node.id === paneId ? node : null;
  return findLeafById(node.children[0], paneId) || findLeafById(node.children[1], paneId);
}

export function findLeafBySessionId(node: SplitNode, sessionId: string): LeafNode | null {
  if (node.type === 'leaf') return node.sessionId === sessionId ? node : null;
  return findLeafBySessionId(node.children[0], sessionId) || findLeafBySessionId(node.children[1], sessionId);
}

export function getAllLeaves(node: SplitNode): LeafNode[] {
  if (node.type === 'leaf') return [node];
  return [...getAllLeaves(node.children[0]), ...getAllLeaves(node.children[1])];
}

export function getFirstLeaf(node: SplitNode): LeafNode {
  if (node.type === 'leaf') return node;
  return getFirstLeaf(node.children[0]);
}

/**
 * Remove a leaf node from the tree. Returns the new tree root, or null if tree is empty.
 * When a branch has only one child left, it collapses to that child.
 */
export function removeLeaf(root: SplitNode, targetPaneId: string): SplitNode | null {
  if (root.type === 'leaf') {
    return root.id === targetPaneId ? null : root;
  }

  function recurse(node: SplitNode): SplitNode | null {
    if (node.type === 'leaf') {
      return node.id === targetPaneId ? null : node;
    }
    const left = recurse(node.children[0]);
    const right = recurse(node.children[1]);
    if (left === null && right === null) return null;
    if (left === null) return right;
    if (right === null) return left;
    return { ...node, children: [left, right] };
  }

  return recurse(root);
}

/**
 * Swap the sessions of two leaves (by pane id), keeping the tree shape and
 * pane numbers fixed — only which session sits in each position changes.
 * Used for drag-to-rearrange.
 */
export function swapLeafSessions(root: SplitNode, paneA: string, paneB: string): SplitNode {
  const la = findLeafById(root, paneA);
  const lb = findLeafById(root, paneB);
  if (!la || !lb) return root;
  const sa = la.sessionId;
  const sb = lb.sessionId;
  function recurse(node: SplitNode): SplitNode {
    if (node.type === 'leaf') {
      if (node.id === paneA) return { ...node, sessionId: sb };
      if (node.id === paneB) return { ...node, sessionId: sa };
      return node;
    }
    return { ...node, children: [recurse(node.children[0]), recurse(node.children[1])] };
  }
  return recurse(root);
}

/**
 * Move a pane next to a target pane (drag-to-rearrange / insert-reorder).
 * Removes the source leaf, then replaces the target leaf with a new branch
 * splitting in `direction`, with the moved pane placed `before` or after the
 * target. The moved pane keeps its id (and therefore its pane number).
 */
export function movePaneAdjacent(
  root: SplitNode,
  sourcePaneId: string,
  targetPaneId: string,
  direction: SplitDirection,
  before: boolean,
): SplitNode {
  if (sourcePaneId === targetPaneId) return root;
  const sourceLeaf = findLeafById(root, sourcePaneId);
  if (!sourceLeaf) return root;
  const moved: LeafNode = { type: 'leaf', id: sourceLeaf.id, sessionId: sourceLeaf.sessionId };

  const removed = removeLeaf(root, sourcePaneId);
  if (!removed) return root; // source was the only pane

  function recurse(node: SplitNode): SplitNode {
    if (node.type === 'leaf') {
      if (node.id !== targetPaneId) return node;
      const children: [SplitNode, SplitNode] = before ? [moved, node] : [node, moved];
      return { type: 'branch', id: generatePaneId(), direction, ratio: 0.5, children };
    }
    return { ...node, children: [recurse(node.children[0]), recurse(node.children[1])] };
  }
  const result = recurse(removed);
  // If the target vanished (shouldn't happen), keep the original tree.
  return findLeafById(result, sourcePaneId) ? result : root;
}

export function updateRatio(root: SplitNode, branchId: string, newRatio: number): SplitNode {
  if (root.type === 'leaf') return root;
  if (root.id === branchId) {
    return { ...root, ratio: newRatio };
  }
  return {
    ...root,
    children: [
      updateRatio(root.children[0], branchId, newRatio),
      updateRatio(root.children[1], branchId, newRatio),
    ],
  };
}
