import type { ManagedTerminal } from './terminal-types';

type SessionDisposedListener = (sessionId: string) => void;

const sessionDisposedListeners = new Set<SessionDisposedListener>();

/** Register session cleanup without importing the terminal registry. */
export function onTerminalSessionDisposed(listener: SessionDisposedListener): () => void {
  sessionDisposedListeners.add(listener);
  return () => { sessionDisposedListeners.delete(listener); };
}

/** Notify every cleanup listener; one faulty listener must not block teardown. */
export function notifyTerminalSessionDisposed(sessionId: string): void {
  for (const listener of sessionDisposedListeners) {
    try {
      listener(sessionId);
    } catch {
      // A misbehaving disposer must not break session teardown.
    }
  }
}

/** Drop ownership before closing. A synchronous close must not schedule a retry. */
export function disconnectTerminal(mt: ManagedTerminal): void {
  if (mt.reconnectTimer != null) clearTimeout(mt.reconnectTimer);
  mt.reconnectTimer = null;
  if (mt.replayTimer != null) clearTimeout(mt.replayTimer);
  mt.replayTimer = null;
  if (mt.graceTimer != null) clearTimeout(mt.graceTimer);
  mt.graceTimer = null;
  mt._transferGrace = false;
  const { transport, ws } = mt;
  mt.transport = null;
  mt.ws = null;
  try { transport?.close(); } catch (error) { console.warn('IPC close failed', error); }
  try { ws?.close(); } catch (error) { console.warn('WebSocket close failed', error); }
}

export function startTransferGrace(mt: ManagedTerminal): void {
  if (mt.graceTimer != null) clearTimeout(mt.graceTimer);
  mt._transferGrace = true;
  mt.graceTimer = setTimeout(() => {
    mt.graceTimer = null;
    mt._transferGrace = false;
  }, 3000);
}

/** A late unsubscribe must never touch a new session that reused the id. */
export function subscribeSession<T>(groups: Map<string, Set<T>>, id: string, callback: T): () => void {
  const listeners = groups.get(id) ?? new Set<T>();
  groups.set(id, listeners);
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
    if (!listeners.size && groups.get(id) === listeners) groups.delete(id);
  };
}
