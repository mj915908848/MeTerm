import { uiButton, labelDialog } from './ui-controls';
import { t } from './i18n';
import { loadSettings } from './themes';
import { extractCommand, queryTldr } from './tldr-help';
import { createTldrCard } from './tldr-card';

export { isDangerousCommand } from './ai-danger-patterns';

export function confirmDangerousCommand(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'ai-danger-overlay';

    const dialog = document.createElement('div');
    dialog.className = 'ai-danger-dialog';

    const title = document.createElement('div');
    title.className = 'ai-danger-title';
    title.textContent = t('aiDangerConfirmTitle');
    labelDialog(dialog, title.textContent, true);

    const msg = document.createElement('div');
    msg.className = 'ai-danger-msg';
    msg.textContent = t('aiDangerConfirmMsg');

    const cmdPreview = document.createElement('pre');
    cmdPreview.className = 'ai-danger-cmd';
    cmdPreview.textContent = cmd;

    const actions = document.createElement('div');
    actions.className = 'ai-danger-actions';

    const cancelBtn = uiButton('ai-danger-btn ai-danger-btn-cancel');
    cancelBtn.textContent = t('aiDangerConfirmCancel');

    const runBtn = uiButton('ai-danger-btn ai-danger-btn-run');
    runBtn.textContent = t('aiDangerConfirmRun');

    const close = (result: boolean) => {
      overlay.remove();
      resolve(result);
    };

    cancelBtn.addEventListener('click', () => close(false));
    runBtn.addEventListener('click', () => close(true));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(false); });

    actions.appendChild(cancelBtn);
    actions.appendChild(runBtn);
    dialog.appendChild(title);
    dialog.appendChild(msg);
    dialog.appendChild(cmdPreview);

    // Embed tldr help if available
    const settings = loadSettings();
    if (settings.tldrEnabled) {
      const cmdName = extractCommand(cmd);
      if (cmdName) {
        queryTldr(cmdName).then((result) => {
          if (result.found && result.page) {
            const card = createTldrCard(result.page, { compact: true });
            card.style.marginTop = '8px';
            dialog.insertBefore(card, actions);
          }
        }).catch(() => { /* ignore */ });
      }
    }

    dialog.appendChild(actions);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    cancelBtn.focus();
  });
}
