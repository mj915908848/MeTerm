import type { SessionStatus } from './terminal-types';

interface SessionLeaf { sessionId: string }

// Re-resolve the destination after every awaited connection. A tab can survive
// the pane, or a competing reconnect may already have replaced its session.
export function installSession(
  leaf: SessionLeaf | null | undefined,
  expected: string,
  next: string,
  install: () => void,
  release: (id: string) => void,
): boolean {
  if (leaf?.sessionId !== expected) {
    release(next);
    return false;
  }
  leaf.sessionId = next;
  try {
    install();
  } catch (error) {
    leaf.sessionId = expected;
    release(next);
    throw error;
  }
  if (!expected.startsWith('pending-')) release(expected);
  return true;
}

export function sessionCallbacks(
  current: () => { tabId: string; focused: boolean } | null,
  onStatus: (tabId: string, status: SessionStatus) => void,
  onTitle: (tabId: string, title: string) => void,
  disconnected: (tabId: string) => void,
) {
  return {
    status(status: SessionStatus) {
      const pane = current();
      if (!pane) return;
      if (pane.focused) onStatus(pane.tabId, status);
      if (status === 'ended' || status === 'disconnected' || status === 'notfound') disconnected(pane.tabId);
    },
    title(title: string) {
      const pane = current();
      if (title && pane?.focused) onTitle(pane.tabId, title);
    },
  };
}
