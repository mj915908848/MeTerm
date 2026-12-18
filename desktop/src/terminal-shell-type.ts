import { onTerminalSessionDisposed } from './terminal-session-lifecycle.ts';

// Both terminal OSC events and hook detection can report a shell. This hint
// belongs to the session and does not establish that a hook is installed.
const detected = new Map<string, string>();

export function setShellType(sessionId: string, shellType: string): void {
  detected.set(sessionId, shellType);
}

/** Environment descriptions must not present a command fallback as a fact. */
export function knownShellType(sessionId: string): string | null {
  return detected.get(sessionId) ?? null;
}

export function getShellType(sessionId: string): string {
  return knownShellType(sessionId) ?? 'bash';
}

onTerminalSessionDisposed(sessionId => detected.delete(sessionId));
