import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { AICapsuleManager } from './ai-capsule';
import { t } from './i18n';
import { isGalleryView, isHomeView, supportsConnectionWorkflow } from './app-state';
import { TabManager } from './tabs';
import { TerminalRegistry } from './terminal';

export function setupSelectionActions(): void {
  if (!supportsConnectionWorkflow) return;
  const bar = document.createElement('div');
  bar.className = 'selection-actions';
  const close = () => {
    bar.remove();
    bar.replaceChildren();
  };
  document.addEventListener('pointerdown', event => {
    if (bar.contains(event.target as Node)) event.preventDefault();
    else close();
  }, true);
  window.addEventListener('resize', close);
  document.addEventListener('wheel', close, true);
  document.addEventListener('keydown', close, true);
  document.addEventListener('mouseup', event => {
    const id = TabManager.getActiveSessionId();
    if (event.button !== 0 || isHomeView || isGalleryView || !id
      || !(event.target instanceof Element && event.target.closest('.terminal-container .xterm'))) return;
    const text = TerminalRegistry.getSessionSelection(id);
    if (!text.trim()) return;
    close();
    const action = (label: string, run: () => void) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = () => {
        close();
        if (!isHomeView && !isGalleryView && TabManager.getActiveSessionId() === id
          && TerminalRegistry.getSessionSelection(id) === text) run();
      };
      bar.append(button);
    };
    action(t('selectionCopy'), () => { void writeText(text).catch(console.warn); });
    action(t('selectionAskAI'), () => AICapsuleManager.draftSelection(id, text));
    document.body.append(bar);
    bar.style.left = Math.max(6, Math.min(innerWidth - bar.offsetWidth - 6, event.clientX - bar.offsetWidth / 2)) + 'px';
    bar.style.top = (event.clientY + bar.offsetHeight + 16 < innerHeight
      ? event.clientY + 12 : event.clientY - bar.offsetHeight - 12) + 'px';
  });
}
