import type { Text } from '@codemirror/state';
import { changedLines, MAX_PREVIEW_CHARS, MAX_PREVIEW_LINES } from './editor-diff';
import { t } from './i18n';

export function showEditorDiff(path: string, saved: Text, current: Text): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'editor-diff-dialog';
  dialog.setAttribute('aria-label', t('editorDiff'));
  const title = document.createElement('strong');
  title.textContent = path;
  const legend = document.createElement('div');
  legend.textContent = t('editorDiffHint');
  const body = document.createElement('pre');
  body.tabIndex = 0;
  const tooLarge = [saved, current].some(doc =>
    doc.length > MAX_PREVIEW_CHARS || doc.lines > MAX_PREVIEW_LINES);
  const lines = tooLarge ? null : changedLines(saved.toString(), current.toString());
  if (!lines) body.textContent = t('editorDiffLimit');
  else if (!lines.length) body.textContent = t('editorDiffEmpty');
  else {
    for (const line of lines) {
      const row = document.createElement('span');
      row.className = line.kind === '+' ? 'added' : 'removed';
      row.textContent = line.kind + ' ' + String(line.line).padStart(5) + '  ' + line.text + '\n';
      body.append(row);
    }
  }
  const close = document.createElement('button');
  close.className = 'editor-format-btn';
  close.textContent = t('editorDiffClose');
  close.onclick = () => dialog.close();
  dialog.append(title, legend, body, close);
  dialog.onclose = () => dialog.remove();
  dialog.addEventListener('keydown', event => event.stopPropagation());
  document.body.append(dialog);
  dialog.showModal();
}
