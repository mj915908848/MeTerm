import { icon as uiIcon } from './icons';
// ─── AI Capsule: AI Bar DOM Builder ─────────────────────────
// Builds the AI Bar element (model selector, input, buttons) and
// manages its placeholder overlay SVG icons. Extracted from
// ai-capsule.ts to slim the manager class.

import { t } from './i18n';
import { loadSettings } from './themes';
import { updateModelLabel, buildModelDropdown } from './ai-capsule-model-ui';
import type { AICapsuleInstance } from './ai-capsule-types';
import {
  PopupResizeState,
  adjustPopupMaxHeight,
  observePopupResize,
  unobservePopupResize,
} from './ai-capsule-popup-resize';

export interface BarDomCallbacks {
  createTrustSwitcher: () => HTMLDivElement;
  createThinkingToggle: () => HTMLDivElement;
  hideBar: () => void;
}

// ─── SVG icons ─────────────────────────────────────────────

/**
 * Paperclip icon for the "attach image" button.
 * Sized to fill the 16×16 viewBox so it visually matches the other
 * AI bar buttons (terminal / LLM / history / chat-history).
 */
export const ATTACH_ICON_SVG = uiIcon('paperclip', 16);

// ─── SVG key icon fragments (shared) ───────────────────────

const ENTER_KEY_SVG = uiIcon('cornerDownLeft', 14, 'key-icon');
const CMD_ICON_SVG = uiIcon('terminal', 14, 'key-icon');
const BOT_ICON_SVG = uiIcon('bot', 14, 'key-icon');

function modKeySvg(): string {
  const isMac = navigator.userAgent.includes('Mac');
  return isMac
    ? uiIcon('command', 14, 'key-icon')
    : `<svg class="key-icon key-icon-wide" viewBox="0 0 24 14" width="24" height="14"><text x="12" y="11" text-anchor="middle" font-size="10" font-family="system-ui, -apple-system, sans-serif" fill="currentColor">Ctrl</text></svg>`;
}

// ─── Create Bar Element ─────────────────────────────────────

export function createBarElement(
  sessionId: string,
  _isSSH: boolean,
  popupState: PopupResizeState,
  cb: BarDomCallbacks,
): HTMLDivElement {
  const bar = document.createElement('div');
  bar.className = 'ai-bar';
  bar.dataset.sessionId = sessionId;

  // Model selector (clickable dropdown)
  const modelSelect = document.createElement('div');
  modelSelect.className = 'ai-bar-model-select';

  const modelLabel = document.createElement('span');
  modelLabel.className = 'ai-bar-model-label';
  updateModelLabel(modelLabel);

  const modelArrow = document.createElement('span');
  modelArrow.className = 'ai-bar-model-arrow';
  modelArrow.innerHTML = uiIcon('chevronDown', 8);

  const modelDropdown = document.createElement('div');
  modelDropdown.className = 'ai-bar-model-dropdown styled-scrollbar';
  modelDropdown.style.display = 'none';
  buildModelDropdown(modelDropdown, modelLabel);

  modelSelect.appendChild(modelLabel);
  modelSelect.appendChild(modelArrow);
  modelSelect.appendChild(modelDropdown);

  // Toggle dropdown on click
  modelSelect.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = modelDropdown.style.display !== 'none';
    if (isOpen) {
      modelDropdown.style.display = 'none';
      modelSelect.classList.remove('open');
      unobservePopupResize(popupState);
      popupState.manualHeight = false;
    } else {
      buildModelDropdown(modelDropdown, modelLabel);
      modelDropdown.style.display = '';
      modelSelect.classList.add('open');
      const aiBar = modelSelect.closest('.ai-bar') as HTMLElement;
      if (aiBar) {
        adjustPopupMaxHeight(popupState, modelDropdown, aiBar);
        observePopupResize(popupState, modelDropdown, aiBar);
      }
    }
  });

  // Close dropdown on outside click
  document.addEventListener('click', () => {
    modelDropdown.style.display = 'none';
    modelSelect.classList.remove('open');
    unobservePopupResize(popupState);
    popupState.manualHeight = false;
  });

  // Input wrapper (for custom placeholder overlay)
  const inputWrap = document.createElement('div');
  inputWrap.className = 'ai-bar-input-wrap';

  // A textarea so pasted multi-line text survives and Shift+Enter can add
  // a line; it grows with its content (see syncBarInputHeight).
  const input = document.createElement('textarea');
  input.rows = 1;
  input.className = 'ai-bar-input';
  input.placeholder = ' '; // non-empty so :placeholder-shown works
  input.autocapitalize = 'off';
  input.setAttribute('autocorrect', 'off');
  input.spellcheck = false;

  // Custom placeholder with SVG key icons
  const phOverlay = document.createElement('div');
  phOverlay.className = 'ai-bar-placeholder';
  const modKey = modKeySvg();
  // Default placeholder (will be synced properly after create via syncBarPlaceholder)
  phOverlay.innerHTML = `<span class="ai-ph-seg">${CMD_ICON_SVG}${ENTER_KEY_SVG}</span><span class="ai-ph-sep">/</span><span class="ai-ph-seg">${BOT_ICON_SVG}${modKey}<span class="ai-ph-plus">+</span>${ENTER_KEY_SVG}</span>`;

  inputWrap.appendChild(input);
  inputWrap.appendChild(phOverlay);

  // Send to terminal button (Enter)
  const termBtn = document.createElement('button');
  termBtn.className = 'ai-bar-btn ai-bar-btn-term';
  termBtn.title = `${t('aiSendCommand')} (Enter)`;
  termBtn.innerHTML = uiIcon('terminal', 16);

  // Send to LLM button (Ctrl+Enter)
  const llmBtn = document.createElement('button');
  llmBtn.className = 'ai-bar-btn ai-bar-btn-llm';
  llmBtn.title = `${t('aiSendPrompt')} (Ctrl+Enter)`;
  llmBtn.innerHTML = uiIcon('arrowUp', 16);

  // LLM chat history button
  const chatHistBtn = document.createElement('button');
  chatHistBtn.className = 'ai-bar-btn ai-bar-btn-chat-history';
  chatHistBtn.title = t('aiChatHistory');
  chatHistBtn.innerHTML = uiIcon('recent', 16);

  // LLM chat history panel (hidden by default)
  const chatHistPanel = document.createElement('div');
  chatHistPanel.className = 'ai-bar-chat-history-panel';
  chatHistPanel.style.display = 'none';

  // History button
  const histBtn = document.createElement('button');
  histBtn.className = 'ai-bar-btn ai-bar-btn-history';
  histBtn.title = t('aiHistory');
  histBtn.innerHTML = uiIcon('listRestart', 16);

  // History panel (hidden by default)
  const histPanel = document.createElement('div');
  histPanel.className = 'ai-bar-history-panel';
  histPanel.style.display = 'none';

  // Attach image button — opens file picker; right-click pastes
  // from clipboard via the Rust fallback. The actual event wiring
  // happens in wireImageAttachmentHandlers (image-attach.ts).
  // The SVG fills the full 16×16 viewBox so it visually matches
  // the other AI bar buttons.
  const attachBtn = document.createElement('button');
  attachBtn.className = 'ai-bar-btn ai-bar-btn-attach';
  attachBtn.title = t('aiAttachBtnTitle');
  attachBtn.innerHTML = ATTACH_ICON_SVG;

  bar.appendChild(modelSelect);
  bar.appendChild(inputWrap);
  bar.appendChild(termBtn);
  bar.appendChild(llmBtn);
  bar.appendChild(attachBtn);
  bar.appendChild(chatHistBtn);
  bar.appendChild(chatHistPanel);
  bar.appendChild(histBtn);
  bar.appendChild(histPanel);

  // Trust level switcher
  const trustSwitcher = cb.createTrustSwitcher();
  bar.appendChild(trustSwitcher);

  // Thinking-mode quick toggle (per-request flag — flipping mid-run is safe)
  const thinkingToggle = cb.createThinkingToggle();
  bar.appendChild(thinkingToggle);

  // Hide AI bar button (always last)
  const hideBtn = document.createElement('button');
  hideBtn.className = 'ai-bar-btn ai-bar-btn-hide';
  hideBtn.title = t('aiBarHide');
  hideBtn.innerHTML = uiIcon('chevronDown', 16);
  hideBtn.addEventListener('click', () => cb.hideBar());
  bar.appendChild(hideBtn);

  return bar;
}

// ─── Input height ────────────────────────────────────────────

/** Tallest the bar input grows before it scrolls (about 6 lines). */
const BAR_INPUT_MAX_PX = 120;
const BAR_INPUT_LINE_PX = 24;

/**
 * Fit the AI Bar textarea to its content. Call after any change to its
 * value; programmatic assignments don't fire `input`.
 */
export function syncBarInputHeight(input: HTMLTextAreaElement | null | undefined): void {
  if (!input) return;
  input.style.height = '';
  const needed = input.value ? input.scrollHeight : BAR_INPUT_LINE_PX;
  const height = Math.min(Math.max(needed, BAR_INPUT_LINE_PX), BAR_INPUT_MAX_PX);
  input.style.height = `${height}px`;
  input.style.overflowY = needed > BAR_INPUT_MAX_PX ? 'auto' : 'hidden';
  input.closest('.ai-bar')?.classList.toggle('ai-bar--multiline', height > BAR_INPUT_LINE_PX);
}

// ─── Sync Placeholder ────────────────────────────────────────

/**
 * Sync AI Bar placeholder based on current state:
 * - Side mode active: command-only (Enter → terminal)
 * - Agent mode: swapped (Enter → Agent, Ctrl+Enter → terminal)
 * - Default: Enter → terminal, Ctrl+Enter → Agent
 */
export function syncBarPlaceholder(instance: AICapsuleInstance): void {
  const ph = instance.element.querySelector('.ai-bar-placeholder') as HTMLDivElement;
  if (!ph) return;

  const modKey = modKeySvg();
  const sideActive = instance.element.classList.contains('ai-bar--side-active');
  const agentMode = loadSettings().aiEnterSendsToAgent;
  const chatActive = instance.chatOpen || instance.chatMinimized;

  if (sideActive) {
    // Side mode: AI Bar is command-only
    ph.innerHTML = `<span class="ai-ph-seg">${CMD_ICON_SVG}${t('aiPlaceholderCmd')}${ENTER_KEY_SVG}</span>`;
  } else if (chatActive) {
    // Chat open/minimized: Enter → Agent
    ph.innerHTML = `<span class="ai-ph-seg">${BOT_ICON_SVG}${t('aiPlaceholderAgentMode')}${ENTER_KEY_SVG}</span>`;
  } else if (agentMode) {
    // Agent mode: Enter → Agent, Ctrl+Enter → Terminal
    ph.innerHTML = `<span class="ai-ph-seg">${BOT_ICON_SVG}${ENTER_KEY_SVG}</span><span class="ai-ph-sep">/</span><span class="ai-ph-seg">${CMD_ICON_SVG}${modKey}<span class="ai-ph-plus">+</span>${ENTER_KEY_SVG}</span>`;
  } else {
    // Default: Enter → Terminal, Ctrl+Enter → Agent
    ph.innerHTML = `<span class="ai-ph-seg">${CMD_ICON_SVG}${ENTER_KEY_SVG}</span><span class="ai-ph-sep">/</span><span class="ai-ph-seg">${BOT_ICON_SVG}${modKey}<span class="ai-ph-plus">+</span>${ENTER_KEY_SVG}</span>`;
  }
}
