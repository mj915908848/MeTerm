import { icon as uiIcon } from './icons';
// ─── AI Capsule: Thinking-mode toggle ──────────────────────
// Quick on/off button for `aiEnableThinking`. Mirrors the trust
// switcher's wiring so it can be mounted in both the bottom-mode
// AI bar and the side panel.

import { loadSettings, updateSettings } from './themes';
import { t } from './i18n';
import type { AICapsuleInstance } from './ai-capsule-types';

/** Brain icon — outline when off, filled-ish when on. */
const ICON_SVG = uiIcon('brain', 16);

/**
 * Build the thinking-mode quick-toggle button.
 *
 * Switching is per-request on the API side (DeepSeek / Qwen / GLM /
 * MiMo all treat `enable_thinking` / `thinking.type` as a per-call
 * flag), so flipping mid-conversation is safe — the next LLM call
 * picks up the new value.
 */
export function createThinkingToggle(
  capsules: Map<string, AICapsuleInstance>,
  appendSystemNotice: (inst: AICapsuleInstance, text: string) => void,
): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'ai-bar-thinking-toggle';

  const btn = document.createElement('button');
  btn.className = 'ai-bar-btn ai-bar-btn-thinking';
  btn.innerHTML = ICON_SVG;

  const sync = () => {
    const on = loadSettings().aiEnableThinking;
    btn.classList.toggle('active', on);
    const state = on ? t('aiThinkingOn') : t('aiThinkingOff');
    btn.title = `${t('aiEnableThinking')} · ${state}\n${t('aiEnableThinkingHint')}`;
    btn.dataset.state = on ? 'on' : 'off';
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const s = updateSettings({ aiEnableThinking: !loadSettings().aiEnableThinking });
    sync();
    const label = s.aiEnableThinking ? t('aiThinkingOn') : t('aiThinkingOff');
    for (const [, inst] of capsules) {
      appendSystemNotice(inst, label);
    }
  });

  sync();
  wrapper.appendChild(btn);
  return wrapper;
}
