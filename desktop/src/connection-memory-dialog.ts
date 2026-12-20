import { icon as uiIcon } from './icons';
import type { SSHConnectionConfig } from './ssh';
import { createMemoryEditor } from './ai-host-memory-editor';
import { hostNotesKey } from './ai-host-notes';
import { getLanguage } from './i18n';
import './styles/ai-skills.css';

export function openConnectionMemory(config: SSHConnectionConfig): void {
  if (document.querySelector('dialog[open]')) return;
  const address = config.host + ':' + (config.port || 22);
  const key = hostNotesKey(true, address);
  if (!key) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'ai-skills';
  const title = (getLanguage() === 'zh' ? '主机备忘 · ' : 'Host notes · ') + address;
  dialog.setAttribute('aria-label', title);
  const header = document.createElement('header');
  header.textContent = title;
  const close = document.createElement('button');
  close.innerHTML = uiIcon('x', 13);
  close.setAttribute('aria-label', getLanguage() === 'zh' ? '关闭' : 'Close');
  close.onclick = () => dialog.close();
  header.append(close);
  dialog.append(header, createMemoryEditor(key, { maxHeight: 420 }));
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
