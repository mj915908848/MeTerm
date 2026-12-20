import { sshConfigMap } from './app-state';
import { DrawerManager } from './drawer';

export interface HistoryEntry {
  cwd?: string;
  durationMs?: number;
  exitCode?: number;
  command: string;
  timestamp: number;
  source: 'manual' | 'ai';
}

// Keep the original storage prefix so existing command history stays readable.
export const MAX_HISTORY = 100;
export const HISTORY_STORAGE_KEY = 'meterm-ai-history';

export function getHistoryKey(sessionId: string): string {
  const info = DrawerManager.getServerInfo(sessionId) ?? sshConfigMap.get(sessionId);
  if (info) return `${info.username}@${info.host}:${info.port}`;
  return 'local';
}

export function storageKey(historyKey: string): string {
  return `${HISTORY_STORAGE_KEY}:${historyKey}`;
}

export function loadHistory(historyKey: string): HistoryEntry[] {
  try {
    const stored = localStorage.getItem(storageKey(historyKey));
    if (stored) {
      const entries = JSON.parse(stored);
      if (Array.isArray(entries)) return entries.filter(e => typeof e?.command === 'string');
    }
  } catch { /* ignore */ }
  return [];
}

export function saveHistory(historyKey: string, history: HistoryEntry[]): void {
  try {
    localStorage.setItem(storageKey(historyKey), JSON.stringify(history));
  } catch { /* ignore */ }
}
