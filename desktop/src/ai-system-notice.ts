import { icon as uiIcon } from './icons.ts';
/**
 * System notices in the chat (retries, context compression, mode switches)
 * render as one centered pill so they read as timeline events, not as part
 * of a reply. Live and restored conversations share this builder so the two
 * look the same.
 */
export type NoticeTone = 'info' | 'warn';

const ICON_INFO = uiIcon('about', 11);
const ICON_WARN = uiIcon('triangleAlert', 11);

/** Older notices were framed as "── text ──"; the pill does that job now. */
export function stripNoticeRule(text: string): string {
  return text.replace(/^[─—-]{2,}\s*/, '').replace(/\s*[─—-]{2,}$/, '');
}

export function buildSystemNotice(text: string, tone: NoticeTone = 'info'): HTMLElement {
  const row = document.createElement('div');
  row.className = 'ai-system-notice';
  row.dataset.tone = tone;
  const pill = document.createElement('span');
  pill.className = 'ai-system-notice-pill';
  pill.innerHTML = tone === 'warn' ? ICON_WARN : ICON_INFO;
  const label = document.createElement('span');
  label.textContent = stripNoticeRule(text);
  pill.appendChild(label);
  row.appendChild(pill);
  return row;
}
