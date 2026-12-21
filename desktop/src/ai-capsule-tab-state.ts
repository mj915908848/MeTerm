// ─── AI Capsule: Tab-scoped agent state registry ─────────────
// Manages the shared TabState objects (one per tab) that back the
// per-pane AICapsuleInstance delegating accessors. Split out of
// ai-capsule.ts to keep that file under the 1000-line cap after
// the per-tab refactor.
//
// Contract: every AICapsuleInstance created by AICapsuleManager
// holds a reference to a TabState looked up here by tabId. All
// fields listed in TAB_STATE_FIELDS are forwarded to this object
// via Object.defineProperties (see wireTabStateDelegation in
// ai-capsule-types.ts).

import { AIAgent } from './ai-agent';
import { TabManager } from './tabs';
import type { TabState } from './ai-capsule-types';
import { getSavedLayoutMode } from './ai-capsule-layout';

/**
 * Resolve the tabId that owns this session. Falls back to an
 * orphan bucket keyed by sessionId so TabState never accidentally
 * crosses between unrelated sessions in the pathological case
 * where a capsule is created before the session is attached to a
 * tab (shouldn't happen in normal flow).
 */
export function resolveTabIdForSession(sessionId: string): string {
  const tab = TabManager.findTabBySessionId(sessionId);
  return tab ? tab.id : `__orphan_${sessionId}`;
}

/**
 * Preserve tab state while a reconnect replaces the terminal session.
 */
export class TabStateRegistry {
  constructor(private changed: (previous: string | null, next: string | null) => void) {}

  private states = new Map<string, TabState>();

  /** Return true iff a TabState already exists for `tabId`. */
  has(tabId: string): boolean {
    return this.states.has(tabId);
  }

  /** Return the TabState for `tabId`, or null if none exists. */
  get(tabId: string): TabState | null {
    return this.states.get(tabId) ?? null;
  }

  /** Get or lazily create the TabState for a given tabId. */
  getOrCreate(tabId: string): TabState {
    const existing = this.states.get(tabId);
    if (existing) return existing;
    let conversationId = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const changed = this.changed;
    const state: TabState = {
      tabId,
      agent: new AIAgent(),
      messages: [],
      get currentConversationId() { return conversationId; },
      set currentConversationId(next) {
        if (next === conversationId) return;
        const previous = conversationId;
        conversationId = next;
        changed(previous, next);
      },
      conversationHost: undefined,
      agentAbort: null,
      agentDone: null,
      draftText: '',
      activeRunTargetPaneNumber: null,
      chatPanel: null,
      chatOpen: false,
      chatMinimized: false,
      isStreaming: false,
      streamBuffer: '',
      streamMsgEl: null,
      reasoningBuffer: '',
      chatHistoryOpen: false,
      chatHistoryPanel: null,
      layoutMode: getSavedLayoutMode(),
      sidePanel: null,
      sideResizeHandle: null,
      sideInputArea: null,
      sideInput: null,
      pendingImages: [],
      pendingAttachments: [],
    };
    this.states.set(tabId, state);
    changed(null, conversationId);
    return state;
  }

  /**
   * Fully tear down a tab's shared state. The caller is expected to
   * have already detached / destroyed all per-pane capsules for this
   * tab; this only disposes the agent run and rips the tab-scoped
   * DOM (chatPanel, sidePanel) out of the document.
   */
  destroy(tabId: string): void {
    const state = this.states.get(tabId);
    if (!state) return;
    state.agentAbort?.();
    state.agent.abort();
    state.disposeMessages?.();
    state.disposeHistory?.();
    state.sidePanel?.remove();
    state.sideResizeHandle?.remove();
    state.chatPanel?.remove();
    this.states.delete(tabId);
    this.changed(state.currentConversationId, null);
  }
}
