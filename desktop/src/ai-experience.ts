// Evidence is scoped to one run. No transcripts, commands or outputs are
// retained here. A model can propose a lesson, never commit it.
export const EXPERIENCE_SETTING = 'meterm-ai-suggest-experience';
export const EXPERIENCE_LIMIT = 240;
export interface ExperienceDraft { key: string; sessionId: string; text: string }

export function suggestionsEnabled(): boolean {
  try { return globalThis.localStorage?.getItem(EXPERIENCE_SETTING) !== 'off'; }
  catch { return false; }
}

export const experiencePrompt = `
Only if a troubleshooting or deployment task is complete and verified, and you learned a reusable lesson specific to the default host, optionally end the final answer with one separate plain-text line:
[MeTerm lesson] symptom or situation → proven solution and how to check it
Write it in the user's language, at most 240 characters. Skip routine tasks, incomplete work, facts already in host notes, temporary state, secrets, raw output, and personal preferences. Do not call save_host_note for a lesson. The user decides whether to keep it.`;

export class ExperienceEvidence {
  private steps = 0;
  private verified = false;
  private blocked = false;

  observe(tool: string, result: string, failed: boolean) {
    if (tool === 'todo_write') return;
    if (tool === 'save_host_note') this.blocked = true;
    const command = tool === 'run_command' || tool === 'watch_terminal';
    if (command || ['read_file', 'write_file', 'edit_file', 'read_terminal', 'upload_file'].includes(tool)) {
      this.steps++;
    }
    this.verified = !failed && (command
      ? /^(?:\[pane: \d+\]\n)?\[status: completed, (?:elapsed: [^\]\n]+, )?exit: 0\](?:\n|$)/.test(result)
      : tool === 'read_file' && !!result.trim());
  }

  canSuggest(unverified: boolean): boolean {
    return !this.blocked && this.steps >= 2 && this.verified && !unverified;
  }
}

// Conservative screening before display and again after any manual edits.
export function safeLesson(text: string): boolean {
  return !!text.trim() && text.length <= EXPERIENCE_LIMIT
    && !/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/.test(text)
    && !/(?:password|passwd|passphrase|secret|token|api[ _-]?key|access[ _-]?key|private[ _-]?key|authorization|bearer\s|cookie|密码|口令|密钥|令牌|验证码|私钥|凭据)/i.test(text)
    && !/(?:\w+:\/\/[^\s/]+@|[?&][\w.-]+=|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|eyJ)[a-z\d_-]{8,}|[a-z\d_+=/-]{40,}|<<<|>>>|\[MeTerm lesson\])/i.test(text);
}

export function splitLesson(reply: string): { answer: string; lesson?: string } {
  const match = /\n\[MeTerm lesson\][ \t]+([^\r\n]+)$/.exec(reply.trimEnd());
  if (!match) return { answer: reply };
  const answer = reply.slice(0, match.index).trimEnd();
  // Never reinterpret an example inside a code block as a proposed note.
  if (!answer.trim() || (answer.match(/^\s*(?:```|~~~)/gm)?.length ?? 0) % 2) return { answer: reply };
  const text = match[1].trim();
  return safeLesson(text) && !/[?？]$/.test(answer) ? { answer, lesson: text } : { answer };
}

// Keep a possible marker out of the live transcript, including the partial
// transcript persisted on cancellation. Final rendering uses the full answer.
export function streamAnswer(emit: (token: string) => void) {
  const marker = '\n[MeTerm lesson]';
  let pending = '';
  let hidden = false;
  return (token: string) => {
    if (hidden) return;
    pending += token;
    const at = pending.indexOf(marker);
    if (at >= 0) {
      if (at) emit(pending.slice(0, at));
      hidden = true;
      pending = '';
      return;
    }
    const last = pending.lastIndexOf('\n');
    if (last >= 0 && marker.startsWith(pending.slice(last))) {
      if (last) emit(pending.slice(0, last));
      pending = pending.slice(last);
    } else {
      if (pending) emit(pending);
      pending = '';
    }
  };
}
