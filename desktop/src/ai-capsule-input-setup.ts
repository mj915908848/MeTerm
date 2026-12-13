// ─── AI Capsule: Input Event Handling ───────────────────────
// Sets up the keyboard/button event handlers on the AI Bar input.
// Handles prompt vs command detection, streaming, aborting,
// history/chat-history search mode, etc.

import { t } from './i18n';
import { syncBarInputHeight } from './ai-capsule-bar-dom';
import { loadSettings, updateSettings } from './themes';
import { TerminalRegistry } from './terminal';
import type { AICapsuleInstance } from './ai-capsule-types';
import { fuzzyMatch } from './ai-capsule-history';

export interface InputSetupHost {
  // Prompt detection
  looksLikePrompt(text: string): boolean;
  // Streaming state hooks
  sendToLLM(instance: AICapsuleInstance, text: string): boolean;
  collapseActiveThinking(instance: AICapsuleInstance): void;
  finalizeMessage(instance: AICapsuleInstance, text: string): void;
  // Chat panel control
  openChat(instance: AICapsuleInstance): void;
  minimizeChat(instance: AICapsuleInstance): void;
  closeHistory(instance: AICapsuleInstance): void;
  closeChatHistory(instance: AICapsuleInstance): void;
  // UI feedback
  hideAgentPulse(instance: AICapsuleInstance): void;
  updateButtonHighlight(instance: AICapsuleInstance): void;
  syncBarPlaceholder(instance: AICapsuleInstance): void;
  addHistory(instance: AICapsuleInstance, command: string, source: 'manual' | 'ai'): void;
  // Search-mode state refs
  savedInputValue: Map<string, string>;
}

export function setupInput(instance: AICapsuleInstance, host: InputSetupHost): void {
  const input = instance.element.querySelector('.ai-bar-input') as HTMLTextAreaElement;
  const termBtn = instance.element.querySelector('.ai-bar-btn-term') as HTMLButtonElement;
  const llmBtn = instance.element.querySelector('.ai-bar-btn-llm') as HTMLButtonElement;

  // ── Prompt detection inline hint state ──
  let pendingPromptConfirm = false;

  const showPromptHint = (bar: HTMLElement) => {
    let hint = bar.querySelector('.ai-prompt-hint') as HTMLElement;
    if (!hint) {
      hint = document.createElement('div');
      hint.className = 'ai-prompt-hint';
      hint.innerHTML = `<span class="ai-prompt-hint-text">${t('aiSendToAgentConfirm')}</span>`
        + `<span class="ai-prompt-hint-keys">Enter → Agent &nbsp;/&nbsp; Esc → ${t('aiSendToAgentNo')}</span>`
        + `<label class="ai-prompt-hint-check"><input type="checkbox"><span>${t('aiSendToAgentDontAsk')}</span></label>`;
      bar.appendChild(hint);
    }
    hint.style.display = '';
    bar.classList.add('ai-bar--prompt-pending');
  };

  const dismissPromptHint = () => {
    const hint = instance.element.querySelector('.ai-prompt-hint') as HTMLElement;
    if (hint) hint.style.display = 'none';
    instance.element.classList.remove('ai-bar--prompt-pending');
  };

  // Initial draft text from tab-scoped shared state. When the user
  // switched from a different pane of the same tab, this restores
  // whatever they were typing there.
  if (instance.state.draftText && !input.value) {
    input.value = instance.state.draftText;
    syncBarInputHeight(input);
  }

  // Dismiss hint when input changes + sync draft back to tab state
  // so other panes in the same tab show the same text when focused.
  input.addEventListener('input', () => {
    if (pendingPromptConfirm) {
      pendingPromptConfirm = false;
      dismissPromptHint();
    }
    instance.state.draftText = input.value;
    syncBarInputHeight(input);
  });

  const sendToTerminal = () => {
    const text = input.value.trim();
    if (!text) return;
    pendingPromptConfirm = false;
    dismissPromptHint();
    TerminalRegistry.sendCommand(instance.sessionId, text);
    host.addHistory(instance, text, 'manual');
    input.value = '';
    syncBarInputHeight(input);
    instance.state.draftText = '';
  };

  const sendToLLM = () => {
    if (!host.sendToLLM(instance, input.value.trim())) return;
    input.value = '';
    syncBarInputHeight(input);
    instance.state.draftText = '';
  };

  // ── IME composition tracking ──
  // WKWebView (and some other engines) is inconsistent about the
  // Enter that CONFIRMS an IME candidate:
  //   • Sometimes keyCode === 229 + isComposing === true  → easy to detect
  //   • Sometimes keyCode === 13  + isComposing === true  → also detectable
  //   • Sometimes compositionend fires JUST BEFORE the keydown(13),
  //     so isComposing is already false but the user's intent is
  //     still "pick this candidate, don't submit".
  //
  // We track composition state ourselves and add a small grace
  // window after compositionend so the trailing Enter never leaks
  // through as a "send" action.
  let imeActive = false;
  let imeJustEndedAt = 0;
  const IME_GRACE_MS = 80;

  input.addEventListener('compositionstart', () => {
    imeActive = true;
  });
  // Some browsers fire compositionupdate without compositionstart
  // when switching IMEs mid-stream.
  input.addEventListener('compositionupdate', () => {
    imeActive = true;
  });
  input.addEventListener('compositionend', () => {
    imeActive = false;
    imeJustEndedAt = Date.now();
  });

  /** True if a keydown should be ignored because IME owns this Enter. */
  const isImeKeydown = (e: KeyboardEvent): boolean => {
    if (imeActive) return true;
    if (e.isComposing) return true;
    if (e.keyCode === 229) return true;
    // Trailing-Enter grace period after compositionend.
    if (e.key === 'Enter' && (Date.now() - imeJustEndedAt) < IME_GRACE_MS) return true;
    return false;
  };

  termBtn.addEventListener('click', sendToTerminal);
  llmBtn.addEventListener('click', () => {
    if (instance.isStreaming) {
      const text = input.value.trim();
      if (text) {
        sendToLLM();
      } else {
        instance.agentAbort?.();
        instance.agent.abort();
        host.collapseActiveThinking(instance);
        instance.reasoningBuffer = '';
        if (instance.streamMsgEl && instance.streamBuffer) {
          host.finalizeMessage(instance, instance.streamBuffer);
        } else {
          instance.isStreaming = false;
          instance.streamMsgEl = null;
          instance.streamBuffer = '';
          host.updateButtonHighlight(instance);
          host.hideAgentPulse(instance);
          document.dispatchEvent(new CustomEvent('status-bar-ai', { detail: { active: false, key: instance.tabId } }));
        }
      }
    } else if (instance.chatOpen) {
      // Chat is open: if text → send, if empty → minimize (toggle close)
      const text = input.value.trim();
      if (text) {
        sendToLLM();
      } else {
        host.minimizeChat(instance);
      }
    } else if (instance.chatMinimized) {
      // Restore minimized chat, send if there's text
      host.openChat(instance);
      const text = input.value.trim();
      if (text) sendToLLM();
    } else {
      // Chat not open: if text → send (opens chat), if empty → just open chat
      const text = input.value.trim();
      if (text) {
        sendToLLM();
      } else {
        host.openChat(instance);
      }
    }
  });

  input.addEventListener('keydown', (e) => {
    // IME guard: when the input method editor owns this keydown,
    // pressing Enter is "pick the candidate", NOT "submit". Let the
    // browser deliver the candidate to the input box and bail out.
    // The trailing-Enter grace period (above) catches the case where
    // compositionend fires fractionally before the keydown.
    if (isImeKeydown(e)) return;

    // 弹窗搜索模式下拦截 Enter/Escape
    if (instance.historyOpen || instance.chatHistoryOpen) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (instance.historyOpen) {
          // 选中筛选后的第一条
          const query = input.value.trim();
          const match = instance.filteredHistory ? instance.filteredHistory[0] : query
            ? instance.history.find(h => fuzzyMatch(h.command, query))
            : instance.history[0];
          if (match) {
            host.savedInputValue.set(instance.sessionId, match.command);
          }
          host.closeHistory(instance);
        } else if (instance.chatHistoryOpen) {
          host.closeChatHistory(instance);
        }
        input.focus();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (instance.historyOpen) host.closeHistory(instance);
        if (instance.chatHistoryOpen) host.closeChatHistory(instance);
        input.focus();
        e.stopPropagation();
        return;
      }
      e.stopPropagation();
      return;
    }

    // Shift+Enter adds a line (the textarea's default); every other
    // Enter combination keeps its send meaning below.
    if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.stopPropagation();
      return;
    }

    if (e.key === 'Enter') {
      if (instance.layoutMode === 'side') {
        // Side mode: AI Bar input always sends to terminal
        // Ctrl+Enter focuses side panel input instead
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          if (instance.sideInput) {
            host.openChat(instance);
            instance.sideInput.focus();
          }
        } else {
          sendToTerminal();
          e.preventDefault();
        }
      } else if (instance.isStreaming && (instance.chatOpen || instance.chatMinimized)) {
        // Streaming with chat open → inject message into running agent
        const text = input.value.trim();
        if (text) {
          sendToLLM();
        }
        e.preventDefault();
      } else if (e.ctrlKey || e.metaKey) {
        // Ctrl+Enter: swapped in agent mode
        if (loadSettings().aiEnterSendsToAgent) {
          sendToTerminal(); // agent mode: Ctrl+Enter → terminal
        } else {
          sendToLLM();      // default: Ctrl+Enter → LLM
        }
        e.preventDefault();
      } else if (instance.chatOpen || instance.chatMinimized) {
        sendToLLM();
        e.preventDefault();
      } else {
        // Enter (no modifier, chat not open):
        if (loadSettings().aiEnterSendsToAgent) {
          sendToLLM();      // agent mode: Enter → LLM
        } else if (pendingPromptConfirm) {
          // Second Enter → confirm send to Agent
          pendingPromptConfirm = false;
          dismissPromptHint();
          const dontAsk = instance.element.querySelector('.ai-prompt-hint-check input') as HTMLInputElement;
          if (dontAsk?.checked) {
            updateSettings({ aiEnterSendsToAgent: true });
            host.syncBarPlaceholder(instance);
          }
          sendToLLM();
        } else {
          // default: Enter → terminal, but detect prompts
          const text = input.value.trim();
          if (text && host.looksLikePrompt(text)) {
            e.preventDefault();
            pendingPromptConfirm = true;
            showPromptHint(instance.element);
            return;
          }
          sendToTerminal();
        }
        e.preventDefault();
      }
    }
    if (e.key === 'Escape') {
      if (pendingPromptConfirm) {
        // Esc during prompt confirm → send to terminal
        pendingPromptConfirm = false;
        dismissPromptHint();
        sendToTerminal();
        e.preventDefault();
        return;
      }
      if (instance.isStreaming) {
        instance.agentAbort?.();
        instance.agent.abort();
        instance.isStreaming = false;
        host.updateButtonHighlight(instance);
        if (instance.streamMsgEl) {
          instance.streamMsgEl.classList.remove('streaming');
          // Finalize whatever we have so far
          if (instance.streamBuffer) {
            host.finalizeMessage(instance, instance.streamBuffer);
          }
        }
        document.dispatchEvent(new CustomEvent('status-bar-ai', { detail: { active: false, key: instance.tabId } }));
      } else if (instance.chatOpen) {
        host.minimizeChat(instance);
      }
      host.closeHistory(instance);
    }
    e.stopPropagation();
  });

  input.addEventListener('keyup', (e) => e.stopPropagation());
  input.addEventListener('keypress', (e) => e.stopPropagation());
}
