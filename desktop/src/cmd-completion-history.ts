import type { HistoryEntry } from './ai-capsule-types';
import { shouldRecordTypedLine } from './terminal-history-filter.ts';

// Suggestions are inserted as literal input. Never offer control sequences,
// multi-line commands, invisible direction changes, or common credential forms.
const UNSAFE = /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]|(?:password|passwd|token|secret|api[_-]?key|authorization)\b["']?\s*(?:[:=]|\s)|:\/\/[^/\s:]+:[^/\s]+@/i;

export function canSuggest(prefix: string, beforeCursor: string): boolean {
  return prefix.trim().length >= 2 && beforeCursor.endsWith(prefix)
    && shouldRecordTypedLine(prefix, beforeCursor, false);
}

// Stored history is newest first, already deduplicated and capped at 100.
// Never fall back to another host's commands, even when this host is empty.
export function suggestCommand(
  prefix: string, cwd: string, history: readonly HistoryEntry[], fallback: () => string | null,
): string | null {
  const matches = (text: string) => text.length > prefix.length && text.startsWith(prefix) && !UNSAFE.test(text);
  let recent: string | null = null;
  for (const entry of history) {
    if (!matches(entry.command)) continue;
    if (cwd && entry.cwd === cwd) return entry.command;
    recent ??= entry.command;
  }
  if (recent) return recent;
  const command = fallback();
  return command && matches(command) ? command : null;
}
