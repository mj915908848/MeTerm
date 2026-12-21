import { uiButton } from './ui-controls';
import { escapeHtml } from './status-bar';
import { loadSettings, updateSettings } from './themes';
import { t } from './i18n';
import { permissionModeIcon } from './ai-icons';
import { effectivePermissionMode, PERMISSION_MODES } from './ai-permission-rules';
import { permissionModeLabel } from './ai-permission-labels';
import { bindComposerMenu } from './ai-composer-menu';
import { showToast } from './notify';

/**
 * The permission-mode quick switcher in the AI bar. It edits the same
 * setting as the mode select in Settings › AI, so the two never disagree.
 */
function syncButton(btn: HTMLButtonElement, mode: ReturnType<typeof effectivePermissionMode>) {
  if (btn.dataset.mode !== mode) btn.innerHTML = permissionModeIcon(mode, 16);
  btn.title = `${t('aiPermissionMode')}: ${permissionModeLabel(mode)}`;
  btn.setAttribute('aria-label', btn.title);
  btn.dataset.mode = mode;
}

function syncPermissionButtons() {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.ai-bar-btn-trust');
  if (!buttons.length) return;
  const mode = effectivePermissionMode(loadSettings());
  buttons.forEach(btn => syncButton(btn, mode));
}

let watchingFocus = false;
export function createTrustSwitcher(): HTMLDivElement {
  if (!watchingFocus) {
    window.addEventListener('focus', syncPermissionButtons);
    watchingFocus = true;
  }
  const wrapper = document.createElement('div');
  wrapper.className = 'ai-bar-trust-switcher';

  const btn = uiButton('ai-bar-btn ai-bar-btn-trust');

  const dropdown = document.createElement('div');
  dropdown.className = 'ai-trust-dropdown';
  dropdown.style.display = 'none';

  bindComposerMenu(wrapper, btn, dropdown, close => {
    const currentMode = effectivePermissionMode(loadSettings());
    syncButton(btn, currentMode);
    for (const mode of PERMISSION_MODES) {
      const item = uiButton();
      item.setAttribute('aria-pressed', String(mode === currentMode));
      item.className = `ai-trust-item ${mode === currentMode ? 'active' : ''}`;
      item.innerHTML = `${permissionModeIcon(mode, 14)} <span>${escapeHtml(permissionModeLabel(mode))}</span>`;
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        close();
        if (mode === currentMode) return;
        updateSettings({ aiPermissionMode: mode });
        syncPermissionButtons();
        showToast({ title: t('aiPermissionModeChanged').replace('{mode}', permissionModeLabel(mode)), body: '' });
      });
      dropdown.appendChild(item);
    }
  });
  syncButton(btn, effectivePermissionMode(loadSettings()));
  wrapper.appendChild(btn);
  wrapper.appendChild(dropdown);
  return wrapper;
}
