// ─── AI Capsule: Chat Panel Operations ──────────────────────
// Create / open / minimize / close the chat panel, plus conversation
// restoration and "send to LLM" logic. Extracted from ai-capsule.ts.

import { terminalFailure } from './ai-diagnosis';
import { openSkills, supportsSkills } from './ai-skills-dialog';
import { showResume, supportsTaskResume } from './ai-task-resume-ui';
import { trackRun } from './ai-task-resume';
import { getLanguage, t, tf } from './i18n';
import { installChatScrollFollow, scrollChatToEnd } from './ai-chat-scroll';
import { loadSettings } from './themes';
import { TerminalRegistry } from './terminal';
import { createOverlayScrollbar } from './overlay-scrollbar';
import { renderMarkdown } from './ai-capsule-markdown';
import { buildSystemNotice } from './ai-system-notice';
import { resolveActiveModel } from './ai-provider';
import { thinkingIcon } from './ai-icons';
import {
  SVG_LAYOUT_SIDE, SVG_LAYOUT_BOTTOM,
  switchToSideMode, switchToBottomMode,
  hideSidePanel, showSidePanel,
  updateSideSendButton, getSideSendButton,
  type SideInputCallbacks,
} from './ai-capsule-layout';
import type { AICapsuleInstance, ConvEntry, ChatConversation } from './ai-capsule-types';
import { syncBarPlaceholder } from './ai-capsule-bar-dom';
import { buildModelDropdown, updateModelLabel } from './ai-capsule-model-ui';
import { runAgentWithCallbacks } from './ai-agent-runner';
import { clearPendingImages } from './ai-capsule-image-attach';
import { clearPendingAttachments } from './ai-capsule-file-attach';
import { attachLightboxClick } from './ai-image-lightbox';
import { renderEmptyState } from './ai-empty-state';
import { hostsMatch } from './ai-conversation-host';
import { allowConversationSend, conversationHostLabel, currentConversationHost, focusedRunTarget, previewHostConversation } from './ai-conversation-host-ui';
import { bindLegacyConversation } from './ai-capsule-chat-persistence';
import { announceHostNotes, attachPersistentTodoListener, buildUserMessageActions } from './ai-capsule-chat-ui';
import { renderTodoBoard as renderTodoBoardImport, restoreTodoBoardFromHistory, appendToolCardGrouped, appendToRunGroup, collapseToolGroups } from './ai-capsule-tool-ui';

/** Host interface: methods the extracted functions need from the manager. */
export interface ChatOpsHost {
  capsules: Map<string, AICapsuleInstance>;
  bindChatContextMenu(instance: AICapsuleInstance, container: Element): void;
  buildToolCard(msg: Extract<ConvEntry, { type: 'tool_call' }>): HTMLDivElement;
  bindCommandButtons(instance: AICapsuleInstance, container: Element): void;
  addHistory(instance: AICapsuleInstance, command: string, source: 'manual' | 'ai'): void;
  saveConversation(instance: AICapsuleInstance, snapshot?: { id: string; messages: ConvEntry[]; hostBinding?: ChatConversation['hostBinding'] }): Promise<void>;
  deleteConversation(id: string): Promise<void>;
  /** Same confirmation (and "don't ask for 5 minutes" window) as deleting from the history list. */
  confirmDeleteConversation(): Promise<boolean>;
  closeHistory(instance: AICapsuleInstance): void;
  closeChatHistory(instance: AICapsuleInstance): void;
  updateButtonHighlight(instance: AICapsuleInstance): void;
  /**
   * Announce that the chat side panel changed between open / minimized /
   * closed. The toolbar's AI button is a second view of the same flag, so
   * every state change has to go through here — otherwise the button keeps
   * its last highlight when the panel was closed by anything other than the
   * toolbar itself (panel ✕, minimize, Esc, history popup).
   */
  notifyChatToggled(): void;
  updateChatTitle(instance: AICapsuleInstance, title?: string): void;
  appendUserMessage(
    instance: AICapsuleInstance,
    text: string,
    images?: Array<{ mediaType: string; data: string; label?: string }>,
  ): void;
  showAgentPulse(instance: AICapsuleInstance): void;
  beginAssistantMessage(instance: AICapsuleInstance): void;
  buildAgentCallbacks(instance: AICapsuleInstance): import('./ai-agent').AgentCallbacks;
  showNoConfigHint(instance: AICapsuleInstance): void;
  createTrustSwitcher(): HTMLDivElement;
  createThinkingToggle(): HTMLDivElement;
  toggleChatHistory(instance: AICapsuleInstance, fromSidePanel?: boolean): void;
  /** Inject a user message into an active agent run (without starting
   *  a new run). Used when the user sends text while agent is streaming. */
  injectUserMessage(instance: AICapsuleInstance, text: string): void;
  /** Return the AICapsuleInstance that currently has user focus.
   *  Used by tab-scoped UI (like the side panel) to route actions
   *  to the currently-focused pane within the tab. */
  getActiveInstance?(): AICapsuleInstance | null;
}

// ─── Create Chat Panel ──────────────────────────────────────

function leaveHeaderHistoryView(
  active: AICapsuleInstance, owner: AICapsuleInstance, panel: HTMLDivElement, host: ChatOpsHost,
): void {
  host.closeChatHistory(active);
  if (active !== owner) host.closeChatHistory(owner);
  // The panel is shared by panes in a tab; its visual state can outlive the
  // instance that opened history. Restore it even if that instance lost focus.
  panel.querySelector('.ai-history-preview-drawer')?.remove();
  const history = panel.querySelector('.ai-side-chat-history-view') as HTMLElement | null;
  if (history) history.style.display = 'none';
  const messages = panel.querySelector('.ai-chat-messages') as HTMLElement | null;
  if (messages) messages.style.display = '';
}

/**
 * Links in AI replies open in the system browser. Left alone, a click would
 * navigate the app's own webview away. Installed once, on the document, so
 * it also covers history previews and the host-binding dialog.
 */
let markdownLinkHandlerInstalled = false;
function installMarkdownLinkHandler(): void {
  if (markdownLinkHandlerInstalled) return;
  markdownLinkHandlerInstalled = true;
  document.addEventListener('click', (e) => {
    const link = (e.target as Element | null)?.closest?.('a.ai-md-link') as HTMLAnchorElement | null;
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute('href') ?? '';
    if (!/^https?:\/\//i.test(href)) return;
    void import('@tauri-apps/plugin-opener').then(({ openUrl }) => openUrl(href)).catch(() => {});
  });
}

const HEADER_SVG = 'width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
const SVG_NEW_CHAT = `<svg ${HEADER_SVG}><path d="M8 3H4a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 4 13h7a1.5 1.5 0 0 0 1.5-1.5V8"/><path d="M11.5 2.5l2 2L8 10H6V8z"/></svg>`;
const SVG_CLEAR_CHAT = `<svg ${HEADER_SVG}><path d="M3 4.5h10"/><path d="M6.5 4.5V3h3v1.5"/><path d="M4.5 4.5l.6 8.2a1 1 0 0 0 1 .8h3.8a1 1 0 0 0 1-.8l.6-8.2"/></svg>`;
const SVG_MINIMIZE = `<svg ${HEADER_SVG}><line x1="4" y1="8" x2="12" y2="8"/></svg>`;
const SVG_CLOSE = `<svg ${HEADER_SVG}><line x1="4.5" y1="4.5" x2="11.5" y2="11.5"/><line x1="11.5" y1="4.5" x2="4.5" y2="11.5"/></svg>`;

/** The input the user is typing into for this instance (side textarea or AI Bar). */
function activeChatInput(inst: AICapsuleInstance): HTMLTextAreaElement | null {
  if (inst.layoutMode === 'side' && inst.sideInput) return inst.sideInput;
  return inst.element.querySelector('.ai-bar-input') as HTMLTextAreaElement | null;
}

/** Text of the user message a reply answers: the nearest one above it. */
function questionFor(reply: Element): string {
  let el = reply.previousElementSibling;
  while (el && !el.classList.contains('ai-msg-user')) el = el.previousElementSibling;
  return el?.querySelector('.ai-msg-content')?.textContent ?? '';
}

/** Copy / edit / resend / retry buttons under messages (delegated). */
function bindMessageActions(
  messages: HTMLElement,
  currentInstance: () => AICapsuleInstance,
  host: ChatOpsHost,
): void {
  messages.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest?.('[data-ai-action]') as HTMLElement | null;
    if (!btn || !messages.contains(btn)) return;
    const msg = btn.closest('.ai-msg');
    if (!msg) return;
    const inst = currentInstance();
    const action = btn.dataset.aiAction;
    const text = action === 'retry' ? questionFor(msg) : msg.querySelector('.ai-msg-content')?.textContent ?? '';
    if (!text) return;
    if (action === 'copy') {
      void import('@tauri-apps/plugin-clipboard-manager').then(({ writeText }) => writeText(text)).then(() => {
        btn.textContent = t('commonCopied');
        setTimeout(() => { btn.textContent = t('aiCtxCopy'); }, 1200);
      }).catch(() => {});
    } else if (action === 'edit') {
      const input = activeChatInput(inst);
      if (!input) return;
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      input.setSelectionRange(text.length, text.length);
    } else if ((action === 'resend' || action === 'retry') && !inst.isStreaming) {
      sendToLLMFrom(inst, text, host);
    }
  });
}

export function createChatPanel(
  instance: AICapsuleInstance,
  host: ChatOpsHost,
): HTMLDivElement {
  installMarkdownLinkHandler();
  const panel = document.createElement('div');
  panel.className = 'ai-chat-panel';
  // Tag with the owning session so cross-cutting code (e.g. the
  // pre-wait card mounter in ai-capsule-tool-ui.ts) can locate the
  // right chat panel via DOM query without taking a circular import
  // on AICapsuleManager.
  panel.dataset.sessionId = instance.sessionId;

  // Resize handle at the top edge
  const resizeHandle = document.createElement('div');
  resizeHandle.className = 'ai-chat-resize-handle';
  setupChatResize(panel, resizeHandle);

  // Header
  const header = document.createElement('div');
  header.className = 'ai-chat-header';

  const title = document.createElement('span');
  title.className = 'ai-chat-title';
  title.textContent = t('aiCapsule');

  // Helper: resolve to the currently-focused pane's instance at the
  // moment a header button is clicked. The chat panel is tab-scoped
  // and may have been created by a pane that has since lost focus
  // (or been closed). We still prefer the captured reference if the
  // host can't tell us the current active instance.
  const currentInstance = (): AICapsuleInstance => {
    const active = host.getActiveInstance?.();
    if (active && active.tabId === instance.tabId) return active;
    return instance;
  };

  // New chat button — save current conversation to history, then start fresh
  const newChatBtn = document.createElement('button');
  newChatBtn.className = 'ai-chat-header-btn ai-chat-new';
  newChatBtn.innerHTML = SVG_NEW_CHAT;
  newChatBtn.title = t('aiNewChat');
  newChatBtn.setAttribute('aria-label', t('aiNewChat'));
  newChatBtn.addEventListener('click', () => {
    const inst = currentInstance();
    if (inst.isStreaming) return;
    leaveHeaderHistoryView(inst, instance, panel, host);
    // Save current conversation to history if it has messages
    if (inst.messages.length > 0) {
      const snapshot = { id: inst.currentConversationId, messages: [...inst.messages], hostBinding: inst.conversationHost };
      void host.saveConversation(inst, snapshot);
    }
    // Reset to a fresh conversation
    inst.agent.clear();
    // Unlink any attachment files still lingering (the old conversation
    // is archived — user won't reference those paths again).
    clearPendingAttachments(inst, /* deleteFiles */ true);
    inst.messages = [];
    inst.conversationHost = undefined;
    inst.currentConversationId = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    inst.streamMsgEl = null;
    inst.streamBuffer = '';
    inst.reasoningBuffer = '';
    const msgContainer = panel.querySelector('.ai-chat-messages');
    if (msgContainer) msgContainer.innerHTML = '';
    host.updateChatTitle(inst);
    maybeRenderEmptyState(inst, host);
  });

  const clearBtn = document.createElement('button');
  clearBtn.className = 'ai-chat-header-btn ai-chat-clear';
  clearBtn.innerHTML = SVG_CLEAR_CHAT;
  clearBtn.title = t('aiClearChat');
  clearBtn.setAttribute('aria-label', t('aiClearChat'));
  clearBtn.addEventListener('click', async () => {
    const inst = currentInstance();
    if (inst.isStreaming) return;
    // Clearing deletes the saved file too, so a conversation reopened from
    // history would be gone for good: confirm like the history list does.
    if (inst.messages.length > 0) {
      const convId = inst.currentConversationId;
      if (!(await host.confirmDeleteConversation())) return;
      if (inst.isStreaming || inst.currentConversationId !== convId) return;
    }
    leaveHeaderHistoryView(inst, instance, panel, host);
    // Clear without saving — user explicitly discards
    void host.deleteConversation(inst.currentConversationId);
    inst.agent.clear();
    clearPendingAttachments(inst, /* deleteFiles */ true);
    inst.messages = [];
    inst.conversationHost = undefined;
    inst.currentConversationId = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    inst.streamMsgEl = null;
    inst.streamBuffer = '';
    inst.reasoningBuffer = '';
    const msgContainer = panel.querySelector('.ai-chat-messages');
    if (msgContainer) msgContainer.innerHTML = '';
    host.updateChatTitle(inst);
    maybeRenderEmptyState(inst, host);
  });

  // Layout toggle button
  const layoutBtn = document.createElement('button');
  layoutBtn.className = 'ai-chat-header-btn ai-chat-layout-toggle';
  layoutBtn.innerHTML = instance.layoutMode === 'bottom' ? SVG_LAYOUT_SIDE : SVG_LAYOUT_BOTTOM;
  layoutBtn.title = instance.layoutMode === 'bottom' ? t('aiLayoutSide') : t('aiLayoutBottom');
  layoutBtn.addEventListener('click', () => toggleLayout(currentInstance(), layoutBtn, host));

  // Minimize button
  const minimizeBtn = document.createElement('button');
  minimizeBtn.className = 'ai-chat-header-btn ai-chat-minimize';
  minimizeBtn.innerHTML = SVG_MINIMIZE;
  minimizeBtn.title = t('aiCollapse');
  minimizeBtn.addEventListener('click', () => minimizeChat(currentInstance(), host));

  // Close button
  const closeBtn = document.createElement('button');
  closeBtn.className = 'ai-chat-header-btn ai-chat-close';
  closeBtn.innerHTML = SVG_CLOSE;
  closeBtn.title = t('aiChatClose');
  closeBtn.addEventListener('click', () => closeChatAndSave(currentInstance(), host));

  header.appendChild(title);
  if (supportsSkills) {
    const skills = document.createElement('button');
    skills.className = 'ai-chat-header-btn';
    skills.title = getLanguage() === 'zh' ? 'Agent 技能' : 'Agent Skills';
    skills.setAttribute('aria-label', skills.title);
    skills.innerHTML = `<svg ${HEADER_SVG}><path d="m8 1 7 4-7 4-7-4zM1 8l7 4 7-4M1 11l7 4 7-4"/></svg>`;
    skills.onclick = () => {
      const initial = currentInstance();
      const target = focusedRunTarget(initial);
      const id = initial.currentConversationId;
      const zh = getLanguage() === 'zh';
      openSkills(target ? {
        diagnosis: () => terminalFailure(TerminalRegistry.get(target.sessionId), zh),
        label: conversationHostLabel(target.host) + (zh ? ' · 窗格 ' : ' · Pane ') + target.paneNumber,
        send(prompt) {
          const active = currentInstance();
          const live = focusedRunTarget(active);
          if (!panel.isConnected || !panel.getClientRects().length
            || !live || live.sessionId !== target.sessionId || live.paneNumber !== target.paneNumber
            || !hostsMatch(live.host, target.host) || active.currentConversationId !== id
            || active.isStreaming || active.agentDone || active.state.restoringFile
            || active.pendingImages.length || active.pendingAttachments.length) return false;
          if (!sendToLLMFrom(active, prompt, host)) return false;
          leaveHeaderHistoryView(active, instance, panel, host);
          return true;
        },
      } : undefined);
    };
    header.appendChild(skills);
  }
  header.appendChild(newChatBtn);
  header.appendChild(clearBtn);
  header.appendChild(layoutBtn);
  header.appendChild(minimizeBtn);
  header.appendChild(closeBtn);

  // Messages container
  const messages = document.createElement('div');
  messages.className = 'ai-chat-messages';

  panel.style.position = 'relative';
  panel.appendChild(resizeHandle);
  panel.appendChild(header);
  panel.appendChild(messages);
  createOverlayScrollbar({ viewport: messages, container: messages });
  installChatScrollFollow(messages, panel);
  bindMessageActions(messages, currentInstance, host);

  // Bind context menu on the messages container (event delegation)
  host.bindChatContextMenu(instance, messages);

  return panel;
}

function setupChatResize(panel: HTMLDivElement, handle: HTMLDivElement): void {
  let startY = 0;
  let startH = 0;

  const onMouseMove = (e: MouseEvent) => {
    const delta = startY - e.clientY;
    const header = panel.querySelector('.ai-chat-header') as HTMLElement | null;
    const minH = header ? header.offsetHeight + 6 : 36;
    const maxH = window.innerHeight * 0.8;
    const newH = Math.min(maxH, Math.max(minH, startH + delta));
    panel.style.height = `${newH}px`;
    panel.style.flex = 'none';
    TerminalRegistry.resizeAll();
  };

  const onMouseUp = () => {
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    document.body.classList.remove('ai-chat-resizing');
  };

  handle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    startY = e.clientY;
    startH = panel.offsetHeight;
    document.body.classList.add('ai-chat-resizing');
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });
}

// ─── Open / Minimize / Close ────────────────────────────────

export function openChat(instance: AICapsuleInstance, host: ChatOpsHost): void {
  // Ensure the chat panel DOM exists (tab-scoped — one per tab).
  if (!instance.chatPanel) {
    instance.chatPanel = createChatPanel(instance, host);
    // Wire the persistent todo board listener once the chat panel
    // exists, so plan changes from clear() (between turns) refresh
    // the UI even outside an active run.
    attachPersistentTodoListener(instance, renderTodoBoardImport);
  }

  if (instance.layoutMode === 'side') {
    switchToSideMode(instance, getSideInputCallbacks(host));
    instance.chatPanel!.style.display = '';
  } else {
    // Bottom mode: re-anchor the chat panel directly above THIS
    // pane's AI Bar. The chat panel may have been mounted above a
    // different pane's bar the last time it was shown — moving it
    // here is idempotent when we're already in the right spot.
    const terminalPanel = instance.element.parentElement;
    if (terminalPanel) {
      terminalPanel.insertBefore(instance.chatPanel, instance.element);
    }
    instance.chatPanel.style.display = '';
  }

  // Short-circuit the rest of the open bookkeeping when the chat
  // was already marked open — we only needed to re-anchor the DOM.
  if (instance.chatOpen) {
    TerminalRegistry.resizeAll();
    return;
  }

  instance.chatOpen = true;
  instance.chatMinimized = false;
  host.closeHistory(instance);
  host.closeChatHistory(instance);
  host.updateButtonHighlight(instance);
  host.notifyChatToggled();
  syncBarPlaceholder(instance);
  // Refit terminal to new available height
  TerminalRegistry.resizeAll();
  // If the conversation is empty, show the context-aware welcome block.
  maybeRenderEmptyState(instance, host);
}

/**
 * Render the empty-state card into the messages container if there
 * are no messages yet. Safe to call on every open / clear — the
 * renderer is idempotent and self-guards against non-empty
 * containers. Clicking a quick-prompt pill sends it directly to
 * the LLM via sendToLLMFrom.
 */
function maybeRenderEmptyState(instance: AICapsuleInstance, host: ChatOpsHost): void {
  if (instance.messages.length > 0) return;
  void renderEmptyState(instance, (text) => {
    sendToLLMFrom(instance, text, host);
  });
}

/** Minimize: hide panel but keep conversation alive */
export function minimizeChat(instance: AICapsuleInstance, host: ChatOpsHost): void {
  if (!instance.chatOpen) return;
  if (instance.chatPanel) {
    instance.chatPanel.style.display = 'none';
  }
  // In side mode, hide side panel and restore AI Bar buttons
  if (instance.layoutMode === 'side') {
    hideSidePanel(instance);
    instance.element.classList.remove('ai-bar--side-active');
  }
  instance.chatOpen = false;
  instance.chatMinimized = true;
  host.updateButtonHighlight(instance);
  host.notifyChatToggled();
  syncBarPlaceholder(instance);
  TerminalRegistry.resizeAll();
}

/** Close: save to history then reset conversation */
export function closeChatAndSave(instance: AICapsuleInstance, host: ChatOpsHost): void {
  // Abort streaming if active — prefer the AbortController from the
  // current run(), fall back to agent.abort() for safety.
  if (instance.isStreaming) {
    instance.agentAbort?.();
    instance.agentAbort = null;
    instance.agent.abort();
    instance.isStreaming = false;
    document.dispatchEvent(new CustomEvent('status-bar-ai', { detail: { active: false, key: instance.tabId } }));
    host.updateButtonHighlight(instance);
  }

  // Snapshot messages before clearing, then save asynchronously
  if (instance.messages.length > 0) {
    const snapshot = { id: instance.currentConversationId, messages: [...instance.messages], hostBinding: instance.conversationHost };
    void host.saveConversation(instance, snapshot);
  }

  // Close any open history panels
  host.closeChatHistory(instance);
  host.closeHistory(instance);

  // Reset conversation immediately
  instance.agent.clear();
  instance.messages = [];
  instance.conversationHost = undefined;
  instance.currentConversationId = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  if (instance.chatPanel) {
    const msgContainer = instance.chatPanel.querySelector('.ai-chat-messages');
    if (msgContainer) msgContainer.innerHTML = '';
    instance.chatPanel.style.display = 'none';
  }
  // In side mode, hide side panel and restore AI Bar buttons
  if (instance.layoutMode === 'side') {
    hideSidePanel(instance);
    instance.element.classList.remove('ai-bar--side-active');
  }
  instance.chatOpen = false;
  instance.chatMinimized = false;
  instance.streamMsgEl = null;
  instance.streamBuffer = '';
  instance.reasoningBuffer = '';
  host.updateChatTitle(instance);
  host.updateButtonHighlight(instance);
  host.notifyChatToggled();
  syncBarPlaceholder(instance);
  TerminalRegistry.resizeAll();
}

/** Toggle between bottom and side panel layout */
export function toggleLayout(
  instance: AICapsuleInstance,
  layoutBtn: HTMLButtonElement,
  host: ChatOpsHost,
): void {
  if (instance.layoutMode === 'bottom') {
    switchToSideMode(instance, getSideInputCallbacks(host));
    layoutBtn.innerHTML = SVG_LAYOUT_BOTTOM;
    layoutBtn.title = t('aiLayoutBottom');
  } else {
    switchToBottomMode(instance);
    layoutBtn.innerHTML = SVG_LAYOUT_SIDE;
    layoutBtn.title = t('aiLayoutSide');
  }
  // layoutMode is tab-scoped via the delegating accessors, so
  // changing it on `instance` already propagates to every other
  // capsule in the same tab. No per-instance sync loop needed.
  syncBarPlaceholder(instance);
}

/**
 * Build callbacks for the side panel input area.
 * Exported so ai-capsule.ts can reuse it (mountTo / show need to wire
 * side-mode without constructing a fresh host every time).
 */
export function getSideInputCallbacks(host: ChatOpsHost): SideInputCallbacks {
  return {
    sendToLLM: (instance, text) => sendToLLMFrom(instance, text, host),
    buildModelDropdown: (dropdown, label) => buildModelDropdown(dropdown, label),
    updateModelLabel: (label) => updateModelLabel(label),
    createTrustSwitcher: () => host.createTrustSwitcher(),
    createThinkingToggle: () => host.createThinkingToggle(),
    toggleSideChatHistory: (instance) => host.toggleChatHistory(instance, true),
    toggleLayout: (instance) => {
      const layoutBtn = instance.chatPanel?.querySelector('.ai-chat-layout-toggle') as HTMLButtonElement;
      if (layoutBtn) toggleLayout(instance, layoutBtn, host);
    },
    // Side panel is tab-scoped and outlives individual panes within
    // the tab. When its buttons fire, route the action to whichever
    // pane currently has user focus (tracked by the manager's
    // _lastShownSessionId), and only fall back to the captured
    // reference if for some reason that resolution misses.
    resolveCurrentInstance: (fallback) => {
      const current = host.getActiveInstance?.();
      if (current && current.tabId === fallback.tabId) return current;
      return fallback;
    },
  };
}

/** Send text to LLM from any input source (AI Bar or side panel textarea) */
export function sendToLLMFrom(
  instance: AICapsuleInstance,
  text: string,
  host: ChatOpsHost,
  resuming = false,
): boolean {
  if (!allowConversationSend(instance) || instance.state.restoringFile) return false;
  // Guard: if the agent is already streaming, inject the message into
  // the running conversation instead of starting a new run. This
  // prevents the race condition where a quick-prompt click or side-panel
  // Enter fires a second concurrent runLoop — the old loop gets an
  // implicit abort via agent.send() and the UI sees duplicated replies.
  if (instance.isStreaming) {
    if (text) {
      host.injectUserMessage(instance, text);
      return true;
    }
    return false;
  }

  // Snapshot pending images before we clear them — they'll be attached
  // to this user turn.  Allow empty text if at least one image or file
  // attachment is queued.
  const attached = instance.pendingImages.slice();
  const attachedFiles = instance.pendingAttachments.slice();
  if (!text && attached.length === 0 && attachedFiles.length === 0) return false;

  const settings = loadSettings();
  const resolved = resolveActiveModel(settings.aiProviders, settings.aiActiveModel);
  if (!resolved) {
    openChat(instance, host);
    host.showNoConfigHint(instance);
    return false;
  }

  // Lock the target pane for this run: whichever pane has current
  // focus at Send time is the one the agent commands operate on
  // for the entire run, even if the user switches focus mid-stream.
  const target = focusedRunTarget(instance);
  if (!target || (instance.conversationHost && !hostsMatch(instance.conversationHost, target.host))) return false;
  instance.conversationHost ??= target.host;
  instance.state.activeRunTargetPaneNumber = target.paneNumber;
  instance.state.resumingTask = supportsTaskResume && resuming;
  instance.chatPanel?.querySelector('.ai-task-resume')?.remove();

  openChat(instance, host);
  announceHostNotes(instance);
  host.appendUserMessage(instance, text, attached.length > 0 ? attached : undefined);
  const turn: Extract<ConvEntry, { type: 'user' }> = {
    type: 'user',
    ...(supportsTaskResume && { runStatus: 'active' as const }),
    ...(resuming && { continuesTask: true }),
    content: text,
    images: attached.length > 0 ? attached : undefined,
    timestamp: Date.now(),
    paneNumber: target.paneNumber,
  };
  instance.messages.push(turn);
  clearPendingImages(instance);
  // Clear the strip UI but keep the on-disk files — the agent is
  // about to consume their paths via its system prompt. Files are
  // removed only when the conversation is cleared.
  clearPendingAttachments(instance, /* deleteFiles */ false);
  // Push the snapshot into the agent so the runLoop's system prompt
  // injects the attachment list on every iteration of THIS turn.
  instance.agent.setPendingAttachments(attachedFiles);
  host.updateChatTitle(instance);
  void host.saveConversation(instance);

  instance.isStreaming = true;
  instance.streamBuffer = '';
  document.dispatchEvent(new CustomEvent('status-bar-ai', { detail: { active: true, key: instance.tabId } }));
  host.updateButtonHighlight(instance);
  // Update side panel send button to stop icon
  updateSideSendButton(getSideSendButton(instance), true);
  host.beginAssistantMessage(instance);
  host.showAgentPulse(instance);

  const callbacks = host.buildAgentCallbacks(instance);
  const agentCallbacks = supportsTaskResume
    ? trackRun(turn, callbacks, () => { if (instance.messages.includes(turn)) void host.saveConversation(instance); })
    : callbacks;
  // Dispatch via run() generator so Ctrl+C / Escape can cancel via
  // a single AbortController.  The abort handle is stashed on the
  // instance so all cancellation sites route through the same path.
  const handle = runAgentWithCallbacks(
    instance.agent, text, target.sessionId, agentCallbacks,
    attached.length > 0 ? attached : undefined,
  );
  instance.agentAbort = handle.abort;
  instance.agentDone = handle.done;
  void handle.done.finally(() => {
    // A previous run may finish after its replacement has already started.
    if (instance.agentDone !== handle.done) return;
    instance.agentDone = null;
    if (instance.agentAbort === handle.abort) instance.agentAbort = null;
    instance.state.activeRunTargetPaneNumber = null;
    instance.state.resumingTask = false;
    if (supportsTaskResume && instance.messages.includes(turn)) {
      showResume(instance, request => sendToLLMFrom(instance, request, host, true));
      scrollChatToEnd(instance.chatPanel?.querySelector('.ai-chat-messages'));
    }
  });
  return true;
}

// ─── Restore Conversation ───────────────────────────────────

/** Restore a saved conversation into the main chat panel */
export function restoreConversation(
  instance: AICapsuleInstance,
  conv: ChatConversation,
  host: ChatOpsHost,
): void {
  if (!hostsMatch(conv.hostBinding, currentConversationHost(instance))) {
    previewHostConversation(conv, instance, async target => {
      await bindLegacyConversation(conv.id, target);
      conv.hostBinding = target;
    });
    return;
  }
  // Save current conversation if it has messages
  if (instance.messages.length > 0) {
    const snapshot = { id: instance.currentConversationId, messages: [...instance.messages], hostBinding: instance.conversationHost };
    void host.saveConversation(instance, snapshot);
  }

  // Close chat history panel
  host.closeChatHistory(instance);

  // Reset agent context — abort any in-flight run first.
  instance.agentAbort?.();
  instance.agentAbort = null;
  instance.agent.clear();

  // Restore conversation state
  instance.currentConversationId = conv.id;
  instance.conversationHost = conv.hostBinding;
  instance.messages = conv.messages.map(m => ({ ...m }));
  instance.reasoningBuffer = '';

  // Hand the same history to the agent. `clear()` above wiped its context, and
  // rebuilding only the chat panel is not enough: the panel would show the
  // previous turns while the model started from scratch, so it had no idea which
  // operations had already run. See ai-agent-restore.ts for the mapping.
  instance.agent.restoreHistory(instance.messages);

  // Ensure chat panel exists and is in the correct layout
  if (!instance.chatPanel) {
    instance.chatPanel = createChatPanel(instance, host);
    attachPersistentTodoListener(instance, renderTodoBoardImport);
  }
  if (instance.layoutMode === 'side') {
    switchToSideMode(instance, getSideInputCallbacks(host));
  } else {
    const terminalPanel = instance.element.parentElement;
    if (terminalPanel && instance.chatPanel.parentElement !== terminalPanel) {
      terminalPanel.insertBefore(instance.chatPanel, instance.element);
    }
  }

  // Clear and rebuild message UI
  const msgContainer = instance.chatPanel.querySelector('.ai-chat-messages');
  if (msgContainer) {
    msgContainer.innerHTML = '';
    const addHistory = (cmd: string) => host.addHistory(instance, cmd, 'ai');

    for (const msg of instance.messages) {
      if (msg.type === 'user') {
        const el = document.createElement('div');
        el.className = 'ai-msg ai-msg-user';
        // Phase 2 pane badge, if this restored message was tagged.
        if (msg.paneNumber && msg.paneNumber > 0) {
          const badge = document.createElement('span');
          badge.className = 'ai-msg-pane-badge';
          badge.textContent = tf('aiPaneBadge', { n: msg.paneNumber });
          badge.title = tf('aiPaneSentFrom', { n: msg.paneNumber });
          el.appendChild(badge);
        }
        const c = document.createElement('div');
        c.className = 'ai-msg-content';
        c.textContent = msg.content;
        el.appendChild(c);
        // Re-render any attached images (multimodal user messages).
        if (msg.images && msg.images.length > 0) {
          const row = document.createElement('div');
          row.className = 'ai-user-images';
          for (const img of msg.images) {
            const thumb = document.createElement('div');
            thumb.className = 'ai-user-image-thumb';
            if (img.label) thumb.title = img.label;
            const imgEl = document.createElement('img');
            imgEl.className = 'ai-user-image';
            imgEl.src = `data:${img.mediaType};base64,${img.data}`;
            if (img.label) imgEl.alt = img.label;
            imgEl.loading = 'lazy';
            imgEl.decoding = 'async';
            attachLightboxClick(imgEl);
            thumb.appendChild(imgEl);
            row.appendChild(thumb);
          }
          el.appendChild(row);
        }
        el.appendChild(buildUserMessageActions());
        msgContainer.appendChild(el);

      } else if (msg.type === 'thinking') {
        // Reasoning block — standalone, no bubble.
        // Strip stray think/tool-XML fragments that may have been persisted
        // before sanitization was added.
        const cleanedReasoning = msg.reasoning
          ? msg.reasoning
              .replace(/<\/?think(?:ing)?>/gi, '')
              .replace(/<\/(?:arg_value|tool_call|args|tool_use)>/gi, '')
          : '';
        if (cleanedReasoning) {
          const block = document.createElement('div');
          block.className = 'ai-thinking-block';
          const details = document.createElement('details');
          details.className = 'ai-reasoning';
          const summary = document.createElement('summary');
          summary.innerHTML = `${thinkingIcon(12)} <span>${t('aiThought')}</span>`;
          const textEl = document.createElement('div');
          textEl.className = 'ai-reasoning-text';
          textEl.textContent = cleanedReasoning;
          details.appendChild(summary);
          details.appendChild(textEl);
          block.appendChild(details);
          appendToRunGroup(msgContainer, block);
        }
        // Assistant text — render as regular bubble
        if (msg.content) {
          const el = document.createElement('div');
          el.className = 'ai-msg ai-msg-assistant';
          const c = document.createElement('div');
          c.className = 'ai-msg-content';
          c.innerHTML = renderMarkdown(msg.content, instance.sessionId, addHistory);
          el.appendChild(c);
          msgContainer.appendChild(el);
        }

      } else if (msg.type === 'tool_call') {
        appendToolCardGrouped(msgContainer, host.buildToolCard(msg));

      } else if (msg.type === 'assistant') {
        const el = document.createElement('div');
        el.className = 'ai-msg ai-msg-assistant';
        const c = document.createElement('div');
        c.className = 'ai-msg-content';
        c.innerHTML = renderMarkdown(msg.content, instance.sessionId, addHistory, { retry: true });
        el.appendChild(c);
        msgContainer.appendChild(el);

      } else if (msg.type === 'system') {
        msgContainer.appendChild(buildSystemNotice(msg.content, msg.tone));
      }
    }

    // Restore the persistent TodoBoard from the last `todo_write` in
    // the conversation, if any. The individual tool_call entries for
    // todo_write render as hidden placeholders (buildToolCard above),
    // so the board is the canonical view of the plan — we need to
    // rehydrate it after a reload.
    restoreTodoBoardFromHistory(instance);
    showResume(instance, request => sendToLLMFrom(instance, request, host, true));
    collapseToolGroups(msgContainer);

    host.bindCommandButtons(instance, msgContainer);
    scrollChatToEnd(msgContainer, true);
  }

  // Show chat panel
  instance.chatPanel.style.display = '';
  if (instance.layoutMode === 'side') showSidePanel(instance);
  instance.chatOpen = true;
  instance.chatMinimized = false;
  instance.isStreaming = false;
  instance.streamMsgEl = null;
  instance.streamBuffer = '';
  host.updateChatTitle(instance, conv.title);
  host.updateButtonHighlight(instance);
  TerminalRegistry.resizeAll();
}
