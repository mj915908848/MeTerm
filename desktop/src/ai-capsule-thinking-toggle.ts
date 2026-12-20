import { uiButton } from './ui-controls';
import { icon as uiIcon } from './icons';
// ─── AI Capsule: Thinking-mode toggle ──────────────────────
// Quick on/off button for `aiEnableThinking`. Mirrors the trust
// switcher's wiring so it can be mounted in both the bottom-mode
// AI bar and the side panel.

import { loadSettings, updateSettings } from './themes';
import { t } from './i18n';

const ICON_SVG = uiIcon('brain', 16);

/**
 * Build the thinking-mode quick-toggle button.
 *
 * Switching is per-request on the API side (DeepSeek / Qwen / GLM /
 * MiMo all treat `enable_thinking` / `thinking.type` as a per-call
 * flag), so flipping mid-conversation is safe — the next LLM call
 * picks up the new value.
 */
function syncThinking(btn: HTMLButtonElement, on: boolean) {
  btn.classList.toggle('active', on);
  btn.setAttribute('aria-pressed', String(on));
  btn.setAttribute('aria-label', t('aiEnableThinking'));
  const state = on ? t('aiThinkingOn') : t('aiThinkingOff');
  btn.title = state + '\n' + t('aiEnableThinkingHint');
  btn.dataset.state = on ? 'on' : 'off';
}

export function createThinkingToggle(): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'ai-bar-thinking-toggle';
  const btn = uiButton('ai-bar-btn ai-bar-btn-thinking');
  btn.innerHTML = ICON_SVG;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const s = updateSettings({ aiEnableThinking: !loadSettings().aiEnableThinking });
    document.querySelectorAll<HTMLButtonElement>('.ai-bar-btn-thinking')
      .forEach(button => syncThinking(button, s.aiEnableThinking));
  });
  syncThinking(btn, loadSettings().aiEnableThinking);
  wrapper.appendChild(btn);
  return wrapper;
}
