import { createFileRecorder } from './ai-file-undo';
import type { CommandResult } from './command-tracker';
import { TerminalRegistry } from './terminal';
import { scrollChatToEnd } from './ai-chat-scroll';
import { DrawerManager } from './drawer';
import { openSkills } from './ai-skills-dialog';
import { allowConversationSend, conversationHostLabel, focusedRunTarget, currentConversationHost, matchesRunTarget } from './ai-conversation-host-ui';
import { hostsMatch } from './ai-conversation-host';
import { writeText as clipboardWriteText } from '@tauri-apps/plugin-clipboard-manager';
import { getLanguage, t } from './i18n';
import { confirm } from '@tauri-apps/plugin-dialog';
import { isMacPlatform, isWindowsPlatform } from './app-state';
import { conversationNotesKey } from './ai-host-notes';
import { showToast } from './notify';
import type { ConversationSummary } from './ai-chat-history-store';
import { globalCompletionIndex } from './cmd-completion-data';
import { loadSettings } from './themes';
import { AgentCallbacks } from './ai-agent';
import type { HistoryEntry, AICapsuleInstance, ConvEntry, ChatConversation } from './ai-capsule-types';
import { wireTabStateDelegation } from './ai-capsule-types';
import { TabStateRegistry, resolveTabIdForSession } from './ai-capsule-tab-state';
import { setSessionMetaProvider } from './ai-agent-session-meta';
import {
  toggleChatHistory as toggleChatHistoryFn,
  openChatHistory as openChatHistoryFn,
  closeChatHistory as closeChatHistoryFn,
  renderChatHistoryList as renderChatHistoryListFn,
  handleDeleteConversation as handleDeleteConversationFn,
  reloadChatHistoryWithFilter as reloadChatHistoryWithFilterFn,
  type ChatHistoryPopupHost,
} from './ai-capsule-chat-history-popup';
import {
  hideSidePanel, showSidePanel,
  switchToSideMode,
} from './ai-capsule-layout';
import { isDangerousCommand, confirmDangerousCommand } from './ai-capsule-danger';
import { buildToolCard as buildToolCardFn, appendToolCallCard as appendToolCallCardFn, updateToolResultCard as updateToolResultCardFn, updateToolResultImages as updateToolResultImagesFn, showConfirmCard as showConfirmCardFn } from './ai-capsule-tool-ui';
import { bindChatContextMenu as bindChatContextMenuFn, resolveMessageIndex as resolveMessageIndexFn, showBubbleContextMenu as showBubbleContextMenuFn } from './ai-capsule-context-menu';
import { createTrustSwitcher as createTrustSwitcherFn } from './ai-capsule-trust';
import { createThinkingToggle as createThinkingToggleFn } from './ai-capsule-thinking-toggle';
import {
  getHistoryKey, loadHistory as loadHistoryFn,
  addHistory as addHistoryFn, enterSearchMode as enterSearchModeFn,
  exitSearchMode as exitSearchModeFn,
  renderHistoryPanel as renderHistoryPanelFn, removeHistoryEntry as removeHistoryEntryFn,
} from './ai-capsule-history';
import {
  saveConversation as saveConversationFn, loadConversationSummaries as loadConversationSummariesFn,
  loadConversation as loadConversationFn, pruneConversations as pruneConversationsFn,
  confirmStopRunningTask as confirmStopRunningTaskFn,
  deleteConversation as deleteConversationFn, confirmDeleteConversation as confirmDeleteConversationFn,
  renderChatHistoryListFromCache as renderChatHistoryListFromCacheFn,
} from './ai-capsule-chat-persistence';
import {
  updateButtonHighlight as updateButtonHighlightFn, updateChatTitle as updateChatTitleFn,
  appendUserMessage as appendUserMessageFn, showAgentPulse as showAgentPulseFn,
  hideAgentPulse as hideAgentPulseFn, sinkAgentPulse as sinkAgentPulseFn,
  beginAssistantMessage as beginAssistantMessageFn, ensureStreamBubble as ensureStreamBubbleFn,
  appendStreamToken as appendStreamTokenFn, collapseActiveThinking as collapseActiveThinkingFn,
  appendReasoningToken as appendReasoningTokenFn, finalizeMessage as finalizeMessageFn,
  finalizeThinking as finalizeThinkingFn, showError as showErrorFn,
  appendSystemNotice as appendSystemNoticeFn, buildAgentCallbacks as buildAgentCallbacksFn,
} from './ai-capsule-chat-ui';
import {
  PopupResizeState,
  adjustPopupMaxHeight as adjustPopupMaxHeightFn,
  observePopupResize as observePopupResizeFn,
  unobservePopupResize as unobservePopupResizeFn,
  ensurePopupResizeHandle as ensurePopupResizeHandleFn,
} from './ai-capsule-popup-resize';
import { updateModelLabel as updateModelLabelFn } from './ai-capsule-model-ui';
import {
  createBarElement as createBarElementFn,
  syncBarPlaceholder as syncBarPlaceholderFn,
  syncBarInputHeight,
} from './ai-capsule-bar-dom';
import {
  createChatPanel as createChatPanelFn,
  openChat as openChatFn,
  minimizeChat as minimizeChatFn,
  closeChatAndSave as closeChatAndSaveFn,
  sendToLLMFrom as sendToLLMFromFn,
  restoreConversation as restoreConversationFn,
  getSideInputCallbacks as getSideInputCallbacksFn,
  type ChatOpsHost,
} from './ai-capsule-chat-ops';
import {
  setupInput as setupInputFn,
  type InputSetupHost,
} from './ai-capsule-input-setup';
import { startTerminalCapture as startTerminalCaptureFn } from './ai-capsule-terminal-capture';
import { wireImageAttachmentHandlers, setActiveInstanceGetter } from './ai-capsule-image-attach';

export type { HistoryEntry, AICapsuleInstance, ConvEntry, ChatConversation } from './ai-capsule-types';
export { MAX_HISTORY, HISTORY_STORAGE_KEY } from './ai-capsule-types';

// ── Prompt vs Command detection ──

/** Path-like start patterns — always a command */
const PATH_START = /^(\.\/|\.\.\/|~\/|\/)/;

/** Natural language patterns — strong signal for prompt */
const PROMPT_PATTERNS = /^(what|how|why|when|where|who|can|could|would|should|is|are|does|did|will|help|explain|describe|tell|write|create|generate|fix|debug|refactor|optimize|translate|summarize|review|analyze|compare|please|hey|hi|hello|I |I'm |I've |my |the |this |that |we |our |let me|怎么|什么|为什么|如何|请|帮我|帮忙|解释|告诉|写一个|能不能|可以|是不是|有没有|我想|我要|我需要|你能|你可以|给我|做一个|生成|创建|修复|优化|翻译|分析|比较|列出|总结|描述)/i;

/**
 * Detect if input looks like a natural-language prompt (not a command).
 */
function looksLikePrompt(text: string): boolean {
  if (!text) return false;

  // 1. Path-like → definitely a command
  if (PATH_START.test(text)) return false;

  // 2. Contains Chinese characters → almost certainly a prompt
  if (/[\u4e00-\u9fff]/.test(text)) return true;

  // 3. Too short for English detection (single-word like "ls", "cd")
  if (text.length < 3) return false;

  // 4. Natural language pattern → definitely a prompt
  if (PROMPT_PATTERNS.test(text)) return true;

  // 5. Check first token against completion index (Trie lookup, very fast)
  const firstToken = text.split(/\s/)[0];
  if (firstToken && globalCompletionIndex.ready) {
    const matches = globalCompletionIndex.getMatches(firstToken, 1);
    if (matches.length > 0) return false;
    if (text.includes(' ')) return true;
  }

  // 6. Fallback heuristics (index not ready or single-word input)
  if (text.includes(' ') && text.length > 20) return true;

  return false;
}

// ─── Bottom AI bar collapse persistence ──────────────────────────
// The bottom command bar defaults to collapsed (hidden + floating ∧ button).
// The chat side panel is a separate concern (driven by chatOpen).
const LS_BAR_COLLAPSED = 'meterm-ai-bar-collapsed';
function loadBarCollapsed(): boolean {
  // Default collapsed: only an explicit '0' means "expanded".
  return localStorage.getItem(LS_BAR_COLLAPSED) !== '0';
}
function saveBarCollapsed(collapsed: boolean): void {
  localStorage.setItem(LS_BAR_COLLAPSED, collapsed ? '1' : '0');
}

// ─── AI Capsule Manager ──────────────────────────────────────────

class AICapsuleManagerClass {
  private capsules = new Map<string, AICapsuleInstance>();
  private connectedSessions = new Set<string>();
  private pendingAutoOpen = new Set<string>();
  /** Tab-scoped shared agent state (see ai-capsule-tab-state.ts). */
  private tabStates = new TabStateRegistry();
  private _barHidden = loadBarCollapsed();
  private _floatingBtn: HTMLElement | null = null;
  private _lastShownSessionId: string | null = null;
  private _deleteSkipUntil = 0; // timestamp: skip confirm until this time
  // 弹窗搜索筛选状态
  private _savedPlaceholder = new Map<string, string>();   // sessionId → 原始 placeholder
  private _savedInputValue = new Map<string, string>();    // sessionId → 原始输入值
  private _filterListener = new Map<string, () => void>(); // sessionId → input 监听器引用
  // Popup resize state (extracted into a holder object)
  private _popupState = new PopupResizeState();
  // 缓存已加载的对话列表，用于搜索筛选
  private _cachedConversations = new Map<string, ConversationSummary[]>();

  constructor() {
    document.addEventListener('meterm-terminal-connected', ((event: CustomEvent<{ sessionId: string }>) => {
      const sid = event.detail?.sessionId;
      if (!sid || this.connectedSessions.has(sid)) return;
      this.connectedSessions.add(sid);
      if (!loadSettings().autoOpenAiOnConnect) return;
      this.pendingAutoOpen.add(sid);
      if (this._lastShownSessionId === sid && this.capsules.has(sid)) this.show(sid);
    }) as EventListener);
    // Subscribe to pane closures so the tab-scoped agent can
    // surface a one-shot "Pane N was closed" notice on its next
    // iteration. The event is dispatched from TabManager.closePane.
    document.addEventListener('meterm-pane-closed', ((e: Event) => {
      const detail = (e as CustomEvent<{ tabId: string; paneNumber: number }>).detail;
      if (!detail) return;
      this.tabStates.recordClosureNotice(detail.tabId, detail.paneNumber);
    }) as EventListener);

    // Expose tab-scoped agent metadata (locked target pane +
    // pending closure notices) to the agent loop, which lives in
    // ai-agent.ts and can't import UI code directly.
    setSessionMetaProvider((sessionId) => {
      const tabId = resolveTabIdForSession(sessionId);
      const state = this.tabStates.get(tabId);
      if (!state) {
        return {
          targetPaneNumber: null,
          isTargetCurrent: () => false,
          consumeClosureNotices: () => [],
        };
      }
      const number = state.activeRunTargetPaneNumber;
      const host = state.conversationHost;
      const conversationId = state.currentConversationId;
      // Focus may move freely. Replacing the session, host or conversation invalidates the run.
      const ownsSession = () => this.tabStates.get(tabId) === state
        && state.currentConversationId === conversationId
        && hostsMatch(host, state.conversationHost) && matchesRunTarget(sessionId, tabId, number, host);
      const isTargetCurrent = () => state.activeRunTargetPaneNumber === number && ownsSession();
      return {
        recordFileChange: (isMacPlatform || isWindowsPlatform) && host && number
          ? createFileRecorder(state, host, sessionId, number, ownsSession, isTargetCurrent)
          : undefined,
        resumingTask: state.resumingTask,
        targetPaneNumber: number,
        isTargetCurrent,
        memoryKey: host && isTargetCurrent() ? conversationNotesKey(host) : undefined,
        historyScope: () => {
          if (!(isMacPlatform || isWindowsPlatform) || !host) return;
          const key = conversationNotesKey(host);
          const isCurrent = () => isTargetCurrent() && loadSettings().aiSaveChatHistory;
          if (!isCurrent()) return;
          return {
            host, conversationId, isCurrent, load: loadConversationSummariesFn,
            approve: preview => confirm(t('aiRecallConfirm').replace('{host}', () => key) + '\n\n' + preview,
              { title: t('aiRecallTitle'), kind: 'warning' }),
          };
        },
        consumeClosureNotices: () => {
          const notices = state.pendingClosureNotices.map((n) => n.paneNumber);
          state.pendingClosureNotices = [];
          return notices;
        },
      };
    });
  }

  create(sessionId: string): AICapsuleInstance {
    if (this.capsules.has(sessionId)) {
      return this.capsules.get(sessionId)!;
    }

    const isSSH = DrawerManager.has(sessionId);
    const element = createBarElementFn(sessionId, isSSH, this._popupState, {
      createTrustSwitcher: () => this.createTrustSwitcher(),
      createThinkingToggle: () => this.createThinkingToggle(),
      hideBar: () => this.hideBar(),
    });
    const historyKey = getHistoryKey(sessionId);
    const tabId = resolveTabIdForSession(sessionId);
    const state = this.tabStates.getOrCreate(tabId);

    // Per-pane fields only; the shared (TabState) fields get installed
    // as delegating accessors right after, via wireTabStateDelegation.
    const instance = {
      sessionId,
      tabId,
      state,
      historyKey,
      element,
      selectedModel: '',
      history: this.loadHistory(historyKey),
      lineBuffer: '',
      unsubInput: null,
      unsubShellIdle: null,
      historyOpen: false,
    } as AICapsuleInstance;
    wireTabStateDelegation(instance);

    this.capsules.set(sessionId, instance);
    this.setupInput(instance);
    this.setupHistory(instance);
    this.setupChatHistory(instance);
    this.startTerminalCapture(instance);
    wireImageAttachmentHandlers(instance);
    this.syncBarPlaceholder(instance);

    return instance;
  }

  // ─── Host interface (used by extracted chat-ops + input-setup) ──

  private getChatOpsHost(): ChatOpsHost {
    return {
      capsules: this.capsules,
      bindChatContextMenu: (inst, c) => this.bindChatContextMenu(inst, c),
      buildToolCard: (msg) => this.buildToolCard(msg),
      bindCommandButtons: (inst, c) => this.bindCommandButtons(inst, c),
      addHistory: (inst, cmd, src) => this.addHistory(inst, cmd, src),
      saveConversation: (inst, snap) => this.saveConversation(inst, snap),
      deleteConversation: (id) => this.deleteConversation(id),
      confirmDeleteConversation: async () => Date.now() < this._deleteSkipUntil || this.confirmDeleteConversation(),
      closeHistory: (inst) => this.closeHistory(inst),
      closeChatHistory: (inst) => this.closeChatHistory(inst),
      updateButtonHighlight: (inst) => this.updateButtonHighlight(inst),
      notifyChatToggled: () => document.dispatchEvent(new CustomEvent('ai-chat-toggled')),
      updateChatTitle: (inst, title) => this.updateChatTitle(inst, title),
      appendUserMessage: (inst, text, images) => this.appendUserMessage(inst, text, images),
      showAgentPulse: (inst) => this.showAgentPulse(inst),
      beginAssistantMessage: (inst) => this.beginAssistantMessage(inst),
      buildAgentCallbacks: (inst) => this.buildAgentCallbacks(inst),
      showNoConfigHint: (inst) => this.showNoConfigHint(inst),
      createTrustSwitcher: () => this.createTrustSwitcher(),
      createThinkingToggle: () => this.createThinkingToggle(),
      toggleChatHistory: (inst, fromSide) => this.toggleChatHistory(inst, fromSide ?? false),
      injectUserMessage: (inst, text) => this.injectUserMessage(inst, text),
      getActiveInstance: () => this.getActiveInstance(),
    };
  }

  private getInputSetupHost(): InputSetupHost {
    return {
      looksLikePrompt: (text) => looksLikePrompt(text),
      sendToLLM: (inst, text) => this.sendToLLMFrom(inst, text),
      collapseActiveThinking: (inst) => this.collapseActiveThinking(inst),
      finalizeMessage: (inst, text) => this.finalizeMessage(inst, text),
      openChat: (inst) => this.openChat(inst),
      minimizeChat: (inst) => this.minimizeChat(inst),
      closeHistory: (inst) => this.closeHistory(inst),
      closeChatHistory: (inst) => this.closeChatHistory(inst),
      hideAgentPulse: (inst) => this.hideAgentPulse(inst),
      updateButtonHighlight: (inst) => this.updateButtonHighlight(inst),
      syncBarPlaceholder: (inst) => this.syncBarPlaceholder(inst),
      addHistory: (inst, cmd, src) => this.addHistory(inst, cmd, src),
      savedInputValue: this._savedInputValue,
    };
  }

  // ─── Delegated chat panel ops ──

  private syncBarPlaceholder(instance: AICapsuleInstance): void {
    syncBarPlaceholderFn(instance);
  }

  // ─── Chat panel ops ──────────────────────────────────────────
  // The 'ai-chat-toggled' announcement that keeps the toolbar's AI button in
  // sync is dispatched by the ops layer itself (host.notifyChatToggled), so
  // *every* caller is covered — including the chat panel's own header buttons
  // (✕ / −), which call the ops functions directly and never went through
  // these wrappers.

  private openChat(instance: AICapsuleInstance): void {
    openChatFn(instance, this.getChatOpsHost());
  }

  private minimizeChat(instance: AICapsuleInstance): void {
    minimizeChatFn(instance, this.getChatOpsHost());
  }

  private closeChatAndSave(instance: AICapsuleInstance): void {
    closeChatAndSaveFn(instance, this.getChatOpsHost());
  }

  // ─── Public: toolbar "agent" button entry point ──────────────
  // Toggle the chat side panel for a session (defaults to the active one).
  // Independent of the bottom bar's collapsed state.
  draftSelection(sessionId: string, selection: string): void {
    if (!this.isChatSidebarOpen(sessionId)) this.toggleChatSidebar(sessionId);
    const instance = this.capsules.get(sessionId);
    const input = instance?.sideInput;
    if (!instance?.chatOpen || !input) return;
    const quote = selection.slice(0, 4000).replace(/^/gm, '> ') + (selection.length > 4000 ? '…' : '');
    input.value += (input.value ? '\n' : '') + quote + '\n';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  }

  toggleChatSidebar(sessionId?: string): void {
    const sid = sessionId ?? this._lastShownSessionId
      ?? (this.capsules.keys().next().value as string | undefined);
    if (!sid) return;
    if (!this.capsules.has(sid)) this.create(sid);
    const inst = this.capsules.get(sid)!;
    this._lastShownSessionId = sid;
    if (inst.chatOpen) {
      this.minimizeChat(inst);
    } else {
      this.openChat(inst);
    }
  }

  private async restoreLatestHostHistory(inst: AICapsuleInstance): Promise<void> {
    if (inst.isStreaming || inst.messages.length > 0 || inst.chatHistoryOpen) return;
    const id = inst.currentConversationId;
    const messages = inst.messages;
    const host = currentConversationHost(inst);
    // Disk loading is asynchronous. A user action, focus change or settings
    // change must win over this optional automatic restoration.
    const superseded = (): boolean => {
      const settings = loadSettings();
      return !settings.autoOpenAiOnConnect || !settings.autoRestoreAiHistoryOnConnect
          || this.capsules.get(inst.sessionId) !== inst || this._lastShownSessionId !== inst.sessionId
          || !inst.chatOpen || inst.chatHistoryOpen || inst.isStreaming || inst.messages.length > 0
          || inst.messages !== messages || inst.currentConversationId !== id
          || !hostsMatch(host, currentConversationHost(inst));
    };
    try {
      const summaries = await loadConversationSummariesFn();
      if (superseded()) return;
      const latest = summaries.filter(conv => hostsMatch(conv.hostBinding, host) && conv.messageCount > 0
          && !this.isConversationOpenInOtherTab(inst, conv.id))
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (!latest) return;
      const conv = await loadConversationFn(latest.id);
      if (!conv || superseded() || this.isConversationOpenInOtherTab(inst, conv.id)) return;
      await this.restoreConversation(inst, conv);
    } catch (error) {
      console.warn('[ai] Automatic host history restoration failed:', error);
    }
  }

  /** Whether the chat side panel is currently open for the given/active session. */
  private applyPendingAutoOpen(sessionId: string): void {
    const inst = this.capsules.get(sessionId);
    if (inst && this.pendingAutoOpen.delete(sessionId) && loadSettings().autoOpenAiOnConnect && !inst.chatOpen) {
      this.openChat(inst);
      if (loadSettings().autoRestoreAiHistoryOnConnect) void this.restoreLatestHostHistory(inst);
    }
  }

  isChatSidebarOpen(sessionId?: string): boolean {
    const sid = sessionId ?? this._lastShownSessionId;
    if (!sid) return false;
    return !!this.capsules.get(sid)?.chatOpen;
  }

  previewServerHealth(sessionId: string, snapshot: string, valid: () => boolean): boolean {
    if (!(isMacPlatform || isWindowsPlatform) || !snapshot || !valid()) return false;
    const instance = this.create(sessionId);
    const target = focusedRunTarget(instance);
    if (!target || target.sessionId !== sessionId || !allowConversationSend(instance)) return false;
    const id = instance.currentConversationId;
    openSkills({
      health: true,
      diagnosis: () => snapshot,
      label: conversationHostLabel(target.host) + (getLanguage() === 'zh' ? ' · 窗格 ' : ' · Pane ') + target.paneNumber,
      send: prompt => {
        const live = focusedRunTarget(instance);
        if (!valid() || this.capsules.get(sessionId) !== instance || !live || live.sessionId !== sessionId
            || live.paneNumber !== target.paneNumber || !hostsMatch(live.host, target.host)
            || id !== instance.currentConversationId || instance.isStreaming || instance.agentDone
            || instance.state.restoringFile || instance.chatHistoryOpen
            || instance.pendingImages.length || instance.pendingAttachments.length) return false;
        return this.sendToLLMFrom(instance, prompt);
      },
    });
    return true;
  }

  private sendToLLMFrom(instance: AICapsuleInstance, text: string): boolean {
    return sendToLLMFromFn(instance, text, this.getChatOpsHost());
  }

  private async restoreConversation(instance: AICapsuleInstance, conv: ChatConversation): Promise<void> {
    if (hostsMatch(conv.hostBinding, currentConversationHost(instance))) {
      // Already the live conversation of this tab: the listed copy can be older
      // than what is in memory, so reloading it would drop the newest turns.
      if (conv.id === instance.currentConversationId) {
        this.closeChatHistory(instance);
        return;
      }
      // Each tab rewrites the whole file on save, so a conversation open in two
      // tabs would lose whichever side saved first.
      if (this.isConversationOpenInOtherTab(instance, conv.id)) {
        showToast({ title: t('aiChatOpenElsewhereTitle'), body: t('aiChatOpenElsewhere') });
        return;
      }
      // Switching used to abort the run silently, and the run's abort handling
      // then finished its partial reply into the conversation just opened.
      if (instance.isStreaming) {
        if (!(await confirmStopRunningTaskFn())) return;
        if (!(await this.stopRunAndWait(instance))) return;
        if (conv.id === instance.currentConversationId || this.isConversationOpenInOtherTab(instance, conv.id)) return;
      }
    }
    restoreConversationFn(instance, conv, this.getChatOpsHost());
  }

  /** Abort the running task and let it wrap up into its own conversation. */
  private async stopRunAndWait(instance: AICapsuleInstance): Promise<boolean> {
    if (!instance.isStreaming) return true;
    const done = instance.agentDone;
    instance.agentAbort?.();
    instance.agent.abort();
    if (done) await Promise.race([done, new Promise(resolve => setTimeout(resolve, 3000))]);
    return !instance.isStreaming;
  }

  private isConversationOpenInOtherTab(instance: AICapsuleInstance, convId: string): boolean {
    for (const other of this.capsules.values()) {
      if (other.tabId !== instance.tabId && other.currentConversationId === convId) return true;
    }
    return false;
  }

  // ─── Chat UI (delegated to ai-capsule-chat-ui.ts) ──

  private updateButtonHighlight(instance: AICapsuleInstance): void {
    updateButtonHighlightFn(instance);
  }

  private updateChatTitle(instance: AICapsuleInstance, title?: string): void {
    updateChatTitleFn(instance, title);
  }

  private appendUserMessage(
    instance: AICapsuleInstance,
    text: string,
    images?: Array<{ mediaType: string; data: string; label?: string }>,
  ): void {
    appendUserMessageFn(instance, text, images);
  }

  private showAgentPulse(instance: AICapsuleInstance): void {
    showAgentPulseFn(instance);
  }

  private hideAgentPulse(instance: AICapsuleInstance): void {
    hideAgentPulseFn(instance);
  }

  private beginAssistantMessage(instance: AICapsuleInstance): void {
    beginAssistantMessageFn(instance);
  }

  private ensureStreamBubble(instance: AICapsuleInstance): HTMLDivElement | null {
    return ensureStreamBubbleFn(instance);
  }

  private appendStreamToken(instance: AICapsuleInstance, token: string): void {
    appendStreamTokenFn(instance, token);
  }

  private collapseActiveThinking(instance: AICapsuleInstance): void {
    collapseActiveThinkingFn(instance);
  }

  private appendReasoningToken(instance: AICapsuleInstance, token: string): void {
    appendReasoningTokenFn(instance, token);
  }

  private finalizeMessage(instance: AICapsuleInstance, fullText: string): void {
    finalizeMessageFn(instance, fullText, this._chatUiDeps());
  }

  private finalizeThinking(instance: AICapsuleInstance, text: string): void {
    finalizeThinkingFn(instance, text, {
      addHistory: (i, cmd, src) => this.addHistory(i, cmd, src),
      bindCommandButtons: (i, c) => this.bindCommandButtons(i, c),
    });
  }

  private showError(instance: AICapsuleInstance, message: string): void {
    showErrorFn(instance, message);
  }

  private injectUserMessage(instance: AICapsuleInstance, text: string): void {
    if (!allowConversationSend(instance)) return;
    appendUserMessageFn(instance, text);
    instance.messages.push({ type: 'user', content: text, timestamp: Date.now() });
    void this.saveConversation(instance);
    instance.agent.injectMessage(text);
  }

  /** Shared deps object for chat-ui callbacks. */
  private _chatUiDeps() {
    return {
      addHistory: (i: AICapsuleInstance, cmd: string, src: 'manual' | 'ai') => this.addHistory(i, cmd, src),
      bindCommandButtons: (i: AICapsuleInstance, c: Element) => this.bindCommandButtons(i, c),
      saveConversation: (i: AICapsuleInstance) => { void this.saveConversation(i); },
    };
  }

  private buildAgentCallbacks(instance: AICapsuleInstance): AgentCallbacks {
    return buildAgentCallbacksFn(instance, {
      ...this._chatUiDeps(),
      appendToolCallCard: (i, tn, a) => this.appendToolCallCard(i, tn, a),
      updateToolResultCard: (i, tn, r, e) => this.updateToolResultCard(i, tn, r, e),
      updateToolResultImages: (i, tn, imgs) => this.updateToolResultImages(i, tn, imgs),
      showConfirmCard: (i, tn, a) => this.showConfirmCard(i, tn, a),
    });
  }

  // ─── Agent Tool Call UI (delegated to ai-capsule-tool-ui.ts) ──

  private buildToolCard(msg: Extract<ConvEntry, { type: 'tool_call' }>): HTMLDivElement {
    return buildToolCardFn(msg);
  }

  private appendToolCallCard(instance: AICapsuleInstance, toolName: string, args: Record<string, unknown>): void {
    appendToolCallCardFn(instance, toolName, args, (i) => sinkAgentPulseFn(i), (i, cmd, src) => this.addHistory(i, cmd, src));
  }

  private updateToolResultCard(instance: AICapsuleInstance, toolName: string, result: string, isError: boolean): void {
    updateToolResultCardFn(instance, toolName, result, isError);
  }

  private updateToolResultImages(
    instance: AICapsuleInstance,
    toolName: string,
    images: Array<{ mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; data: string; label?: string }>,
  ): void {
    updateToolResultImagesFn(instance, toolName, images);
  }

  private showConfirmCard(instance: AICapsuleInstance, toolName: string, args: Record<string, unknown>): Promise<boolean | string> {
    return showConfirmCardFn(instance, toolName, args);
  }

  private appendSystemNotice(instance: AICapsuleInstance, text: string): void {
    appendSystemNoticeFn(instance, text);
  }

  /** Create the trust-level quick switcher button for the AI bar (delegated). */
  private createTrustSwitcher(): HTMLDivElement {
    return createTrustSwitcherFn(this.capsules, (inst, text) => this.appendSystemNotice(inst, text));
  }

  /** Create the thinking-mode quick-toggle button (delegated). */
  private createThinkingToggle(): HTMLDivElement {
    return createThinkingToggleFn(this.capsules, (inst, text) => this.appendSystemNotice(inst, text));
  }

  private bindCommandButtons(instance: AICapsuleInstance, container: Element): void {
    // Run buttons
    container.querySelectorAll<HTMLButtonElement>('.ai-cmd-run').forEach((btn) => {
      // This runs again whenever the container re-renders; a second
      // listener would send the command to the terminal twice.
      if (btn.dataset.runBound) return;
      btn.dataset.runBound = 'true';
      btn.addEventListener('click', () => {
        const cmd = btn.dataset.cmd ?? '';
        const sid = btn.dataset.session ?? instance.sessionId;

        const executeCmd = () => {
          TerminalRegistry.sendCommand(sid, cmd);
          this.addHistory(instance, cmd, 'ai');
          btn.textContent = '\u2713';
          btn.classList.add('cmd-executed');
          setTimeout(() => {
            btn.textContent = t('aiRunCommand');
            btn.classList.remove('cmd-executed');
          }, 1500);
        };

        if (isDangerousCommand(cmd)) {
          void confirmDangerousCommand(cmd).then((confirmed) => {
            if (confirmed) executeCmd();
          });
        } else {
          executeCmd();
        }
      });
    });

    // Copy buttons
    container.querySelectorAll<HTMLButtonElement>('.ai-cmd-copy, .ai-response-copy').forEach((btn) => {
      if (btn.dataset.copyBound) return;
      btn.dataset.copyBound = 'true';
      btn.addEventListener('click', async () => {
        const code = btn.dataset.code ?? '';
        const label = btn.classList.contains('ai-response-copy') ? 'aiCopyResponse' : 'aiCopyCode';
        btn.disabled = true;
        try {
          await clipboardWriteText(code);
          btn.textContent = t('commonCopied');
          btn.classList.add('cmd-copied');
        } catch {
          btn.textContent = t('aiCopyFailed');
        } finally {
          setTimeout(() => {
            btn.textContent = t(label);
            btn.classList.remove('cmd-copied');
            btn.disabled = false;
          }, 1200);
        }
      });
    });
    // Inline code (paths, unit names, commands) copies on click.
    container.querySelectorAll<HTMLElement>('.ai-inline-code').forEach((code) => {
      if (code.dataset.copyBound) return;
      code.dataset.copyBound = 'true';
      code.title = t('aiClickToCopy');
      code.addEventListener('click', async () => {
        if (window.getSelection()?.toString()) return; // user is selecting text
        try {
          await clipboardWriteText(code.textContent ?? '');
          code.classList.add('ai-copied');
          code.title = t('commonCopied');
          setTimeout(() => {
            code.classList.remove('ai-copied');
            code.title = t('aiClickToCopy');
          }, 900);
        } catch { /* clipboard unavailable: leave as is */ }
      });
    });
  }

  // ─── Chat Bubble Context Menu (delegated to ai-capsule-context-menu.ts) ──

  private bindChatContextMenu(instance: AICapsuleInstance, container?: Element): void {
    bindChatContextMenuFn(instance, container, {
      resolveMessageIndex: (inst, nodes, pos) => resolveMessageIndexFn(inst, nodes, pos),
      showBubbleContextMenu: (e, items) => showBubbleContextMenuFn(e, items),
      saveConversation: (inst) => { void this.saveConversation(inst); },
    });
  }

  // ─── Terminal command capture (delegated) ──

  private startTerminalCapture(instance: AICapsuleInstance): void {
    startTerminalCaptureFn(instance, (inst, cmd, src, result) => this.addHistory(inst, cmd, src, result));
  }

  // ─── History management (delegated to ai-capsule-history.ts) ──

  private loadHistory(historyKey: string): HistoryEntry[] {
    return loadHistoryFn(historyKey);
  }

  private addHistory(instance: AICapsuleInstance, command: string, source: 'manual' | 'ai', result?: CommandResult): void {
    addHistoryFn(instance, command, source, this.capsules, (inst) => this.renderHistoryPanel(inst), result);
  }

  private enterSearchMode(instance: AICapsuleInstance, placeholder: string, onInput: () => void): void {
    enterSearchModeFn(instance, placeholder, onInput, this._savedPlaceholder, this._savedInputValue, this._filterListener);
  }

  private exitSearchMode(instance: AICapsuleInstance): void {
    exitSearchModeFn(instance, this._savedPlaceholder, this._savedInputValue, this._filterListener);
  }

  private renderHistoryPanel(instance: AICapsuleInstance, filter?: string): void {
    renderHistoryPanelFn(instance, {
      openChat: () => this.openChat(instance),
      ensurePopupResizeHandle: (p, b) => this.ensurePopupResizeHandle(p, b),
      handleDeleteHistoryEntry: (inst, entry) => { void this.handleDeleteHistoryEntry(inst, entry); },
      savedInputValue: this._savedInputValue,
      closeHistory: (inst) => this.closeHistory(inst),
    }, filter);
  }

  private async handleDeleteHistoryEntry(instance: AICapsuleInstance, entry: HistoryEntry): Promise<void> {
    const now = Date.now();
    if (now < this._deleteSkipUntil) {
      removeHistoryEntryFn(instance, entry, this.capsules, (inst) => this.renderHistoryPanel(inst));
      return;
    }
    const confirmed = await this.confirmDeleteConversation();
    if (confirmed) {
      removeHistoryEntryFn(instance, entry, this.capsules, (inst) => this.renderHistoryPanel(inst));
    }
  }

  private toggleHistory(instance: AICapsuleInstance): void {
    if (instance.historyOpen) {
      this.closeHistory(instance);
    } else {
      this.openHistory(instance);
    }
  }

  private openHistory(instance: AICapsuleInstance): void {
    this.closeChatHistory(instance); // 互斥
    // Bottom mode: minimize chat panel so popups don't overlap
    if (instance.layoutMode !== 'side' && instance.chatOpen) {
      this.minimizeChat(instance);
    }
    instance.historyOpen = true;
    const panel = instance.element.querySelector('.ai-bar-history-panel') as HTMLDivElement;
    const btn = instance.element.querySelector('.ai-bar-btn-history') as HTMLButtonElement;
    if (panel) {
      this.renderHistoryPanel(instance);
      panel.style.display = '';
      this.adjustPopupMaxHeight(panel, instance.element);
      this.observePopupResize(panel, instance.element);
    }
    if (btn) btn.classList.add('active');
    // 进入搜索模式
    this.enterSearchMode(instance, t('aiSearchHistory'), () => {
      const input = instance.element.querySelector('.ai-bar-input') as HTMLTextAreaElement;
      this.renderHistoryPanel(instance, input?.value || '');
    });
  }

  private closeHistory(instance: AICapsuleInstance): void {
    if (!instance.historyOpen) return;
    instance.historyOpen = false;
    instance.filteredHistory = undefined;
    const panel = instance.element.querySelector('.ai-bar-history-panel') as HTMLDivElement;
    const btn = instance.element.querySelector('.ai-bar-btn-history') as HTMLButtonElement;
    if (panel) panel.style.display = 'none';
    if (btn) btn.classList.remove('active');
    this.unobservePopupResize();
    this._popupState.manualHeight = false;
    this.exitSearchMode(instance);
  }

  // ─── Input handling (delegated) ─────────────────────────────

  private setupInput(instance: AICapsuleInstance): void {
    setupInputFn(instance, this.getInputSetupHost());
  }

  private showNoConfigHint(instance: AICapsuleInstance): void {
    if (!instance.chatPanel) return;
    const container = instance.chatPanel.querySelector('.ai-chat-messages');
    if (!container) return;

    const msg = document.createElement('div');
    msg.className = 'ai-msg ai-msg-system';
    const content = document.createElement('div');
    content.className = 'ai-msg-content ai-msg-hint';
    content.textContent = t('aiNoConfig');
    msg.appendChild(content);
    container.appendChild(msg);
    scrollChatToEnd(container, true);
  }

  private setupHistory(instance: AICapsuleInstance): void {
    const histBtn = instance.element.querySelector('.ai-bar-btn-history') as HTMLButtonElement;
    histBtn.addEventListener('click', () => this.toggleHistory(instance));

    document.addEventListener('click', (e) => {
      if (!instance.historyOpen) return;
      const target = e.target as HTMLElement;
      if (!instance.element.contains(target)) {
        this.closeHistory(instance);
      }
    });
  }

  // ─── Chat Persistence (delegated to ai-capsule-chat-persistence.ts) ──

  private async saveConversation(instance: AICapsuleInstance, snapshot?: { id: string; messages: ConvEntry[]; hostBinding?: ChatConversation['hostBinding'] }): Promise<void> {
    return saveConversationFn(instance, snapshot);
  }

  /** The history list, with the retention limit applied first. Conversations
   *  open in any tab are never pruned. */
  private async loadConversations(): Promise<ConversationSummary[]> {
    const open = new Set<string>();
    for (const inst of this.capsules.values()) open.add(inst.currentConversationId);
    return pruneConversationsFn(await loadConversationSummariesFn(), open);
  }

  private async deleteConversation(id: string): Promise<void> {
    return deleteConversationFn(id);
  }

  // ─── Chat History Panel ──────────────────────────────────────

  private setupChatHistory(instance: AICapsuleInstance): void {
    const btn = instance.element.querySelector('.ai-bar-btn-chat-history') as HTMLButtonElement;
    if (!btn) return;
    btn.addEventListener('click', () => this.toggleChatHistory(instance));

    document.addEventListener('click', (e) => {
      if (!instance.chatHistoryOpen) return;
      const target = e.target as HTMLElement;
      // Don't close if click is inside AI Bar, side panel, or side input area
      // Scope switches replace the clicked node before this handler runs.
      // The event path still retains the owning history panel.
      if (instance.chatHistoryPanel && e.composedPath().includes(instance.chatHistoryPanel)) return;
      // Modal dialogs of this flow (the delete-conversation confirmation, the
      // dangerous-command warning) are appended to <body>, so their clicks look
      // "outside" every panel above. They are not: treating them as outside
      // clicks closed the history view the moment the user confirmed a
      // deletion, bouncing the panel back to the chat pane.
      if (target.closest?.('.ai-danger-overlay')) return;
      if (instance.element.contains(target)) return;
      if (instance.sidePanel?.contains(target)) return;
      if (instance.sideInputArea?.contains(target)) return;
      this.closeChatHistory(instance);
    });
  }

  /** Build the host contract used by the extracted chat-history popup helpers. */
  private getChatHistoryPopupHost(): ChatHistoryPopupHost {
    return {
      loadConversations: () => this.loadConversations(),
      deleteConversation: (id) => this.deleteConversation(id),
      confirmDeleteConversation: () => this.confirmDeleteConversation(),
      closeHistory: (inst) => this.closeHistory(inst),
      enterSearchMode: (inst, placeholder, onInput) => this.enterSearchMode(inst, placeholder, onInput),
      exitSearchMode: (inst) => this.exitSearchMode(inst),
      restoreConversation: (inst, conv) => { void this.restoreConversation(inst, conv); },
      minimizeChat: (inst) => this.minimizeChat(inst),
      ensurePopupResizeHandle: (p, b) => this.ensurePopupResizeHandle(p, b),
      observePopupResize: (p, b) => this.observePopupResize(p, b),
      unobservePopupResize: () => this.unobservePopupResize(),
      resetPopupManualHeight: () => { this._popupState.manualHeight = false; },
      adjustPopupMaxHeight: (p, b) => this.adjustPopupMaxHeight(p, b),
      getCachedConversations: (sid) => this._cachedConversations.get(sid),
      setCachedConversations: (sid, convs) => { this._cachedConversations.set(sid, convs); },
      deleteCachedConversations: (sid) => { this._cachedConversations.delete(sid); },
      renderListFromCache: (inst, convs, filter) => this.renderChatHistoryListFromCache(inst, convs, filter),
    };
  }

  private toggleChatHistory(instance: AICapsuleInstance, fromSidePanel = false): void {
    toggleChatHistoryFn(instance, this.getChatHistoryPopupHost(), fromSidePanel);
  }

  private openChatHistory(instance: AICapsuleInstance, fromSidePanel = false): void {
    openChatHistoryFn(instance, this.getChatHistoryPopupHost(), fromSidePanel);
  }

  private closeChatHistory(instance: AICapsuleInstance): void {
    closeChatHistoryFn(instance, this.getChatHistoryPopupHost());
  }

  private async renderChatHistoryList(instance: AICapsuleInstance): Promise<void> {
    await renderChatHistoryListFn(instance, this.getChatHistoryPopupHost());
  }

  private renderChatHistoryListFromCache(instance: AICapsuleInstance, convs: ConversationSummary[], filter?: string): void {
    // Skip popup resize handle in side panel mode (inline view doesn't need it)
    const noopResize = () => {};
    const isSideInline = instance.chatHistoryPanel?.classList.contains('ai-side-chat-history-view');
    renderChatHistoryListFromCacheFn(instance, convs, {
      ensurePopupResizeHandle: isSideInline ? noopResize : (p, b) => this.ensurePopupResizeHandle(p, b),
      restoreConversation: (inst, conv) => { void this.restoreConversation(inst, conv); },
      loadConversation: (id) => loadConversationFn(id),
      handleDeleteConversation: (inst, convId) => { void this.handleDeleteConversation(inst, convId); },
    }, filter);
  }

  private async handleDeleteConversation(instance: AICapsuleInstance, convId: string): Promise<void> {
    await handleDeleteConversationFn(
      instance,
      convId,
      this.getChatHistoryPopupHost(),
      () => Date.now() < this._deleteSkipUntil,
    );
  }

  // 重新加载对话列表并保持当前搜索筛选
  private async reloadChatHistoryWithFilter(instance: AICapsuleInstance): Promise<void> {
    await reloadChatHistoryWithFilterFn(instance, this.getChatHistoryPopupHost());
  }

  private confirmDeleteConversation(): Promise<boolean> {
    return confirmDeleteConversationFn((ts) => { this._deleteSkipUntil = ts; });
  }

  // ─── Popup resize (delegated to ai-capsule-popup-resize.ts) ──

  private adjustPopupMaxHeight(panel: HTMLElement, aiBar: HTMLElement): void {
    adjustPopupMaxHeightFn(this._popupState, panel, aiBar);
  }

  private observePopupResize(panel: HTMLElement, aiBar: HTMLElement): void {
    observePopupResizeFn(this._popupState, panel, aiBar);
  }

  private unobservePopupResize(): void {
    unobservePopupResizeFn(this._popupState);
  }

  private ensurePopupResizeHandle(panel: HTMLElement, aiBar: HTMLElement): void {
    ensurePopupResizeHandleFn(this._popupState, panel, aiBar);
  }

  // ─── Lifecycle ─────────────────────────────────────────────────

  mountTo(sessionId: string, container: HTMLElement): void {
    if (!this.capsules.has(sessionId)) {
      this.create(sessionId);
    }
    const instance = this.capsules.get(sessionId)!;

    // AI Bar always mounts in the container (terminal-panel)
    if (instance.element.parentElement !== container) {
      container.appendChild(instance.element);
    }

    if (instance.layoutMode === 'side' && instance.chatOpen) {
      // Side mode: ensure side panel is set up in #main-content
      if (instance.sidePanel && !instance.sidePanel.parentElement) {
        switchToSideMode(instance, getSideInputCallbacksFn(this.getChatOpsHost()));
      }
      instance.element.classList.add('ai-bar--side-active');
    } else {
      // Bottom mode: mount chat panel before the AI bar
      if (instance.chatPanel && instance.chatPanel.parentElement !== container) {
        container.insertBefore(instance.chatPanel, instance.element);
      }
    }
  }

  /**
   * Switch AI Bar to a different session within the same tab (split pane focus).
   */
  switchBarOnly(sessionId: string, container: HTMLElement): void {
    if (!this.capsules.has(sessionId)) {
      this.create(sessionId);
    }
    this.applyPendingAutoOpen(sessionId);

    // Check if ANY session in this tab has side panel chat open
    let sideActive = false;
    this.capsules.forEach((inst) => {
      if (inst.layoutMode === 'side' && inst.chatOpen) sideActive = true;
    });

    // Hide all AI bars
    this.capsules.forEach((inst) => {
      inst.element.style.display = 'none';
    });

    // Mount and show the target session's bar
    const inst = this.capsules.get(sessionId)!;
    if (inst.element.parentElement !== container) {
      container.appendChild(inst.element);
    }
    if (this._barHidden) {
      inst.element.style.display = 'none';
      this._lastShownSessionId = sessionId;
      this.ensureFloatingBtn();
      if (this._floatingBtn) this._floatingBtn.style.display = 'flex';
      return;
    }
    inst.element.style.display = '';
    if (this._floatingBtn) this._floatingBtn.style.display = 'none';
    this._lastShownSessionId = sessionId;

    // If any session in the tab has side panel open, keep bar in side-active mode
    inst.element.classList.toggle('ai-bar--side-active', sideActive);
    this.syncBarPlaceholder(inst);
    const label = inst.element.querySelector('.ai-bar-model-label') as HTMLSpanElement;
    if (label) updateModelLabelFn(label);

    // Bottom mode: chat panel is tab-scoped and shared across all
    // panes of the tab. After swapping which AI Bar is visible, the
    // chat panel must be re-anchored to sit immediately above the
    // new (visible) AI Bar — otherwise it floats above the now-
    // hidden previous pane's bar and the layout looks broken.
    if (inst.chatPanel && inst.layoutMode === 'bottom' && inst.chatOpen) {
      const parent = inst.element.parentElement;
      if (parent) {
        parent.insertBefore(inst.chatPanel, inst.element);
        inst.chatPanel.style.display = '';
      }
    }

    // Restore the tab's shared draft text into the newly-visible
    // AI Bar input so a half-typed message carries over when the
    // user switches between panes of the same tab.
    const barInput = inst.element.querySelector('.ai-bar-input') as HTMLTextAreaElement | null;
    if (barInput) {
      barInput.value = inst.state.draftText || '';
      syncBarInputHeight(barInput);
    }

    // Re-render the pending-image strip on the newly-visible surface
    // (AI Bar / side input area). The strip is tab-scoped via
    // state.pendingImages but its DOM lives on per-pane elements,
    // so switching panes needs to move the rendered strip.
    if (inst.state.pendingImages.length > 0) {
      void import('./ai-capsule-image-attach').then(({ renderPendingStrip }) => {
        renderPendingStrip(inst);
      });
    }
  }

  hideAll(): void {
    this.capsules.forEach((inst) => {
      inst.element.style.display = 'none';
      if (inst.layoutMode === 'side') {
        // Side mode: hide the side panel (it's a separate DOM element)
        if (inst.sidePanel) inst.sidePanel.style.display = 'none';
      } else {
        // Bottom mode: hide chat panel with the bar
        if (inst.chatPanel) inst.chatPanel.style.display = 'none';
      }
    });
  }

  show(sessionId: string): void {
    const inst = this.capsules.get(sessionId);
    if (!inst) return;
    this._lastShownSessionId = sessionId;
    this.applyPendingAutoOpen(sessionId);

    // 1) Bottom AI bar visibility is gated SOLELY by the collapse flag.
    //    (Decoupled from the chat side panel so a collapsed bar never hides
    //    an open chat sidebar.)
    if (this._barHidden) {
      inst.element.style.display = 'none';
      this.ensureFloatingBtn();
      if (this._floatingBtn) this._floatingBtn.style.display = 'flex';
    } else {
      inst.element.style.display = '';
      if (this._floatingBtn) this._floatingBtn.style.display = 'none';
      const label = inst.element.querySelector('.ai-bar-model-label') as HTMLSpanElement;
      if (label) updateModelLabelFn(label);
    }

    // 2) Chat side panel visibility is driven purely by chatOpen (chat is
    //    sidebar-only). Hide every other session's side panel first.
    this.capsules.forEach((other, otherId) => {
      if (otherId !== sessionId && other.sidePanel) hideSidePanel(other);
    });
    if (inst.chatOpen) {
      inst.element.classList.add('ai-bar--side-active');
      if (inst.sidePanel && !inst.sidePanel.parentElement) {
        switchToSideMode(inst, getSideInputCallbacksFn(this.getChatOpsHost()));
      }
      if (inst.chatPanel) inst.chatPanel.style.display = '';
      showSidePanel(inst);
    } else {
      inst.element.classList.remove('ai-bar--side-active');
      if (inst.sidePanel) hideSidePanel(inst);
    }

    // Sync AI bar position with current drawer state (no-op when bar hidden).
    const drawerHeight = DrawerManager.getDrawerHeight(sessionId);
    this.setDrawerOffset(sessionId, drawerHeight);
  }

  setDrawerOffset(sessionId: string, drawerHeight: number): void {
    const inst = this.capsules.get(sessionId);
    if (!inst) return;
    const btn = inst.element.querySelector('.ai-bar-btn-drawer');
    if (btn) {
      btn.classList.toggle('active', drawerHeight > 0);
    }
  }

  has(sessionId: string): boolean {
    return this.capsules.has(sessionId);
  }

  /** Look up the AICapsuleInstance for a session, or null if no capsule
   *  exists for it. Used by the tools layer (e.g. run_command's
   *  pre-emptive wait-card mount) to find the chat panel to render
   *  into without dispatching a DOM CustomEvent. */
  getInstance(sessionId: string): import('./ai-capsule-types').AICapsuleInstance | null {
    return this.capsules.get(sessionId) ?? null;
  }

  destroy(sessionId: string): void {
    const inst = this.capsules.get(sessionId);
    if (!inst) return;
    if (inst.unsubInput) inst.unsubInput();
    if (inst.unsubShellIdle) inst.unsubShellIdle();

    // Always remove the pane-local AI Bar element.
    inst.element.remove();
    this.capsules.delete(sessionId);
    this.connectedSessions.delete(sessionId);
    this.pendingAutoOpen.delete(sessionId);

    // Tab-scoped teardown: only when the LAST pane of this tab is
    // being destroyed. Other panes of the same tab still share the
    // agent / chat panel / side panel, so we must not abort the run
    // or rip the DOM out from under them.
    const tabId = inst.tabId;
    const stillHasSiblings = Array.from(this.capsules.values())
      .some((other) => other.tabId === tabId);
    if (stillHasSiblings) {
      return;
    }

    this.tabStates.destroy(tabId);
    // The run (if any) dies with the tab; its own "finished" event may never
    // arrive, so drop the tab from the status bar's running set here.
    document.dispatchEvent(new CustomEvent('status-bar-ai', { detail: { active: false, key: tabId } }));
  }

  // ─── Active instance accessor ─────────────────────────────────

  /**
   * Return the currently-visible capsule instance, used by paste
   * routing as a fallback when the keystroke target is outside any
   * registered DOM root (e.g. focus is on document.body).
   */
  getActiveInstance(): AICapsuleInstance | null {
    if (this._lastShownSessionId) {
      return this.capsules.get(this._lastShownSessionId) ?? null;
    }
    // Fall back to the first capsule we have, if any.
    const first = this.capsules.values().next().value;
    return first ?? null;
  }

  // ─── Hide / Show bar ──────────────────────────────────────────

  get barHidden(): boolean {
    return this._barHidden;
  }

  hideBar(): void {
    this._barHidden = true;
    saveBarCollapsed(true);
    this.capsules.forEach((inst) => {
      inst.element.style.display = 'none';
    });
    const panel = document.getElementById('terminal-panel');
    if (panel) panel.classList.add('ai-bar-hidden');
    this.ensureFloatingBtn();
    if (this._floatingBtn) this._floatingBtn.style.display = 'flex';
    TerminalRegistry.resizeAll();
  }

  showBar(): void {
    this._barHidden = false;
    saveBarCollapsed(false);
    const panel = document.getElementById('terminal-panel');
    if (panel) panel.classList.remove('ai-bar-hidden');
    if (this._floatingBtn) this._floatingBtn.style.display = 'none';
    if (this._lastShownSessionId) {
      const inst = this.capsules.get(this._lastShownSessionId);
      if (inst) {
        inst.element.style.display = '';
        // Sync side-active class based on current state
        inst.element.classList.toggle('ai-bar--side-active', inst.layoutMode === 'side' && inst.chatOpen);
      }
    }
    TerminalRegistry.resizeAll();
  }

  private ensureFloatingBtn(): void {
    if (this._floatingBtn) return;
    const btn = document.createElement('button');
    btn.className = 'ai-bar-floating-show';
    btn.title = t('aiBarShow');
    btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 15 12 9 18 15"/></svg>`;
    btn.style.display = 'none';
    btn.addEventListener('click', () => this.showBar());
    // Mount on .terminal-area so it doesn't overlap file drawer
    const panel = document.getElementById('terminal-panel');
    const area = panel?.querySelector(':scope > .terminal-area') as HTMLElement | null;
    const parent = area || panel;
    if (parent) parent.appendChild(btn);
    this._floatingBtn = btn;
  }
}

export const AICapsuleManager = new AICapsuleManagerClass();

// Tell the image-attach module how to find the currently-active
// capsule when a paste event arrives outside any registered DOM
// root (e.g. focus is on document.body). Without this, Cmd+V on
// the side panel would silently route nowhere.
setActiveInstanceGetter(() => {
  // Reach into the manager via the public switchBarOnly state.
  // We expose lastShownSessionId via a small accessor.
  return AICapsuleManager.getActiveInstance();
});
