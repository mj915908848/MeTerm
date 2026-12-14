import type { ChatMessage } from './ai-provider';

// Session identity comes from the dispatched call, never from terminal text.
// Weak keys let compaction discard evidence without leaving stale references.
export class TerminalReads {
  private sources = new WeakMap<ChatMessage, { session: string; length: number }>();

  record(message: ChatMessage, session: string): void {
    this.sources.set(message, { session, length: message.content.length });
  }

  // Keep the newest complete copy in the request. Never modify the transcript
  // or skip a live read. Stop at a user turn or a changed snapshot.
  prepare(messages: ChatMessage[]) {
    const latest = new Map<string, string>();
    const seen = new Set<string>();
    let history = messages;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === 'user') break;
      const source = this.sources.get(m);
      if (!source || typeof m.content !== 'string') continue;
      const { session, length } = source;
      if (length !== m.content.length) seen.add(session);
      if (seen.has(session)) continue;
      const previous = latest.get(session);
      if (previous === undefined) {
        latest.set(session, m.content);
      } else if (previous !== m.content) {
        seen.add(session);
      } else if (m.content.length > 256) {
        if (history === messages) history = messages.slice();
        history[i] = { ...m, content: '[Same snapshot as the later read_terminal result for this pane.]' };
      }
    }
    return { history, latest };
  }
}
