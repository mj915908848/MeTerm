import { getLanguage, t, tf } from './i18n';
import { scrollChatToEnd } from './ai-chat-scroll';
import { appendToRunGroup, collapseToolGroups } from './ai-capsule-tool-ui';
import { formatUsage, formatUsageShort } from './ai-token-usage';
import { buildSystemNotice, type NoticeTone } from './ai-system-notice';
import { escapeHtml } from './status-bar';
import { pulseIcon, thinkingIcon, stopIcon } from './ai-icons';
import { renderMarkdown } from './ai-capsule-markdown';
import { updateSideSendButton, getSideSendButton } from './ai-capsule-layout';
import type { AICapsuleInstance } from './ai-capsule-types';
import type { AgentCallbacks } from './ai-agent';
import { notifyAgentComplete, notifyAgentError } from './ai-notifications';
import { attachLightboxClick } from './ai-image-lightbox';
import { removeEmptyState } from './ai-empty-state';
import { conversationNotesKey } from './ai-host-notes';
import { experienceCard } from './ai-experience-card';
import { supportsHostMemory } from './app-state';
import { hostNotesLoadedNotice, hostNotesKeyForSession } from './ai-host-notes-popover';
import { TabManager } from './tabs';

export const LLM_SEND_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 8L7 3.5 13.5 2.5 12.5 9 8 13.5z"/><path d="M2.5 8L6.5 6.5 9.5 9.5 8 13.5"/><circle cx="9.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>`;

export function updateButtonHighlight(instance: AICapsuleInstance): void {
  const termBtn = instance.element.querySelector('.ai-bar-btn-term') as HTMLButtonElement;
  const llmBtn = instance.element.querySelector('.ai-bar-btn-llm') as HTMLButtonElement;
  const chatActive = instance.chatOpen || instance.chatMinimized;
  if (termBtn) termBtn.classList.toggle('chat-active', chatActive);
  if (llmBtn) {
    llmBtn.classList.toggle('chat-active', chatActive);
    if (instance.isStreaming) {
      llmBtn.innerHTML = stopIcon(16);
      llmBtn.classList.add('streaming-active');
      llmBtn.title = t('aiStopGenerating');
    } else {
      llmBtn.innerHTML = LLM_SEND_SVG;
      llmBtn.classList.remove('streaming-active');
      llmBtn.title = `${t('aiSendPrompt')} (Ctrl+Enter)`;
    }
  }
  // Sync side panel send button
  updateSideSendButton(getSideSendButton(instance), instance.isStreaming);
}

export function updateChatTitle(instance: AICapsuleInstance, title?: string): void {
  if (!instance.chatPanel) return;
  const titleEl = instance.chatPanel.querySelector('.ai-chat-title');
  if (!titleEl) return;
  if (title) {
    titleEl.textContent = title.length > 40 ? title.slice(0, 40) + '...' : title;
    return;
  }
  const firstUser = instance.messages.find(m => m.type === 'user');
  if (firstUser) {
    const text = firstUser.content;
    titleEl.textContent = text.length > 40 ? text.slice(0, 40) + '...' : text;
  } else {
    titleEl.textContent = t('aiCapsule');
  }
}

export function appendUserMessage(
  instance: AICapsuleInstance,
  text: string,
  images?: Array<{ mediaType: string; data: string; label?: string }>,
  paneNumber?: number,
): void {
  if (!instance.chatPanel) return;
  const container = instance.chatPanel.querySelector('.ai-chat-messages');
  if (!container) return;
  // First real message of this session ends the empty-state card.
  removeEmptyState(container as HTMLElement);

  const msg = document.createElement('div');
  msg.className = 'ai-msg ai-msg-user';

  // Phase 2: pane badge on the user message. Shown only when the
  // tab has >1 pane — a single-pane tab doesn't need the noise.
  // The badge marks "this message was sent from Pane N, and the
  // agent will default to that pane for the whole run".
  const effectivePane = paneNumber ?? instance.state.activeRunTargetPaneNumber ?? undefined;
  const tab = TabManager.tabs.find((t) => t.id === instance.tabId);
  const hasMultiPane = !!tab && tab.paneNumbers.size >= 2;
  if (hasMultiPane && effectivePane !== undefined && effectivePane > 0) {
    const badge = document.createElement('span');
    badge.className = 'ai-msg-pane-badge';
    badge.textContent = tf('aiPaneBadge', { n: effectivePane });
    badge.title = tf('aiPaneSentFrom', { n: effectivePane });
    msg.appendChild(badge);
  }

  const content = document.createElement('div');
  content.className = 'ai-msg-content';
  if (text) content.textContent = text;
  msg.appendChild(content);

  if (images && images.length > 0) {
    const row = document.createElement('div');
    row.className = 'ai-user-images';
    for (const img of images) {
      const thumb = document.createElement('div');
      thumb.className = 'ai-user-image-thumb';
      if (img.label) thumb.title = img.label;
      const el = document.createElement('img');
      el.className = 'ai-user-image';
      el.src = `data:${img.mediaType};base64,${img.data}`;
      if (img.label) el.alt = img.label;
      el.loading = 'lazy';
      el.decoding = 'async';
      attachLightboxClick(el);
      thumb.appendChild(el);
      row.appendChild(thumb);
    }
    msg.appendChild(row);
  }

  msg.appendChild(buildUserMessageActions());
  container.appendChild(msg);
  scrollChatToEnd(container, true);
}

/**
 * Hover actions under a user message. Clicks are handled by the chat
 * panel's delegated listener (ai-capsule-chat-ops.ts), keyed on
 * data-ai-action.
 */
export function buildUserMessageActions(): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'ai-msg-actions';
  for (const [action, key] of [['copy', 'aiCtxCopy'], ['edit', 'aiMsgEdit'], ['resend', 'aiCtxResend']] as const) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ai-msg-action';
    btn.dataset.aiAction = action;
    btn.textContent = t(key);
    row.appendChild(btn);
  }
  return row;
}

export function showAgentPulse(instance: AICapsuleInstance): void {
  const container = instance.chatPanel?.querySelector('.ai-chat-messages');
  if (!container || container.querySelector('.ai-agent-pulse')) return;
  const pulse = document.createElement('div');
  pulse.className = 'ai-agent-pulse';
  const dots = Array.from({ length: 6 }, (_, i) =>
    `<span class="ai-pulse-dot" style="animation-delay:${i * 0.25}s">·</span>`
  ).join('');
  pulse.innerHTML = `${pulseIcon('var(--accent, #6aa4ff)', 10)} <span class="ai-pulse-label">${t('aiWorking')}</span><span class="ai-pulse-dots">${dots}</span>`;
  container.appendChild(pulse);
  scrollChatToEnd(container);
}

export function hideAgentPulse(instance: AICapsuleInstance): void {
  const container = instance.chatPanel?.querySelector('.ai-chat-messages');
  if (!container) return;
  container.querySelector('.ai-agent-pulse')?.remove();
}

export function sinkAgentPulse(instance: AICapsuleInstance): void {
  const container = instance.chatPanel?.querySelector('.ai-chat-messages');
  if (!container) return;
  const pulse = container.querySelector('.ai-agent-pulse');
  if (pulse) container.appendChild(pulse);
}

export function beginAssistantMessage(instance: AICapsuleInstance): void {
  collapseActiveThinking(instance);
  instance.streamMsgEl = null;
  instance.streamBuffer = '';
  instance.reasoningBuffer = '';
}

export function ensureStreamBubble(instance: AICapsuleInstance): HTMLDivElement | null {
  if (instance.streamMsgEl) return instance.streamMsgEl;
  if (!instance.chatPanel) return null;
  const container = instance.chatPanel.querySelector('.ai-chat-messages');
  if (!container) return null;

  collapseActiveThinking(instance);

  const msg = document.createElement('div');
  msg.className = 'ai-msg ai-msg-assistant streaming';
  const content = document.createElement('div');
  content.className = 'ai-msg-content';

  const cursor = document.createElement('span');
  cursor.className = 'ai-cursor';
  cursor.textContent = '\u258A';
  content.appendChild(cursor);

  msg.appendChild(content);
  container.appendChild(msg);
  sinkAgentPulse(instance);
  scrollChatToEnd(container);

  instance.streamMsgEl = msg;
  return msg;
}

// Streaming renders at most once per animation frame. Providers send a
// token every few milliseconds, and rewriting the whole message (plus a
// forced layout for the scroll) on each one made long replies stutter.
const pendingStreamFrame = new WeakMap<AICapsuleInstance, number>();
const pendingReasoningFrame = new WeakMap<AICapsuleInstance, number>();

function scheduleFrame(
  pending: WeakMap<AICapsuleInstance, number>,
  instance: AICapsuleInstance,
  render: () => void,
): void {
  if (pending.has(instance)) return;
  pending.set(instance, requestAnimationFrame(() => {
    pending.delete(instance);
    render();
  }));
}

export function appendStreamToken(instance: AICapsuleInstance, token: string): void {
  instance.streamBuffer += token;
  ensureStreamBubble(instance);
  scheduleFrame(pendingStreamFrame, instance, () => renderStreamText(instance));
}

/**
 * Apply a streaming update and keep the view pinned to the end, but only if
 * the reader is following: one who scrolled up to reread is left there.
 */
function followStream(container: Element | null | undefined, update: () => void): void {
  update();
  scrollChatToEnd(container);
}

function renderStreamText(instance: AICapsuleInstance): void {
  // The message may have been finalized (buffer reset, bubble replaced)
  // between the token and this frame; the final render already happened.
  if (!instance.streamMsgEl || !instance.streamBuffer) return;
  const content = instance.streamMsgEl.querySelector('.ai-msg-content');
  if (!content) return;
  followStream(instance.chatPanel?.querySelector('.ai-chat-messages'), () => writeStreamText(content, instance.streamBuffer, instance.sessionId));
}

/**
 * Above this size the live preview falls back to plain text: re-rendering
 * the whole reply every frame stops being cheap. The final render on
 * completion is always full markdown.
 */
const LIVE_MARKDOWN_MAX_CHARS = 40_000;

function writeStreamText(content: Element, text: string, sessionId: string): void {
  let node = content.querySelector('.ai-stream-text') as HTMLElement | null;
  if (!node) {
    node = document.createElement('div');
    node.className = 'ai-stream-text';
    content.insertBefore(node, content.querySelector('.ai-cursor'));
  }
  if (text.length > LIVE_MARKDOWN_MAX_CHARS) {
    node.classList.add('ai-stream-plain');
    node.textContent = text;
    return;
  }
  node.classList.remove('ai-stream-plain');
  node.innerHTML = renderMarkdown(text, sessionId, () => {}, { streaming: true });
}

export function collapseActiveThinking(instance: AICapsuleInstance): void {
  const container = instance.chatPanel?.querySelector('.ai-chat-messages');
  if (!container) return;
  const block = container.querySelector('.ai-thinking-block.active');
  if (block) {
    // Write out reasoning still waiting for its frame before the block
    // stops being the active one.
    const textEl = block.querySelector('.ai-reasoning-text');
    if (textEl && instance.reasoningBuffer) textEl.textContent = sanitizeReasoning(instance.reasoningBuffer);
    block.classList.remove('active');
    const details = block.querySelector('details');
    if (details) details.open = false;
    const label = block.querySelector('summary span');
    if (label) {
      const started = Number((block as HTMLElement).dataset.startedAt);
      const secs = started ? Math.round((Date.now() - started) / 1000) : 0;
      label.textContent = secs >= 1 ? `${t('aiThought')} · ${secs}s` : t('aiThought');
    }
  }
}

/**
 * Strip stray XML-like fragments that some providers/models emit into the
 * reasoning stream:
 *   - `<think>` / `</think>` / `<thinking>` / `</thinking>` —
 *     models that wrap thoughts in explicit tags occasionally leak the
 *     literal closing tag at the end of `reasoning_content`.
 *   - `</arg_value>` / `</tool_call>` / `</args>` —
 *     when message history is char-truncated mid-XML, the dangling close
 *     tag gets fed back into the next round and parroted into reasoning.
 * We strip on the cumulative buffer (not the chunk) so that tags split
 * across stream chunks are still caught after the buffer reassembles them.
 */
function sanitizeReasoning(buffer: string): string {
  return buffer
    .replace(/<\/?think(?:ing)?>/gi, '')
    .replace(/<\/(?:arg_value|tool_call|args|tool_use)>/gi, '');
}

export function appendReasoningToken(instance: AICapsuleInstance, token: string): void {
  instance.reasoningBuffer += token;

  const container = instance.chatPanel?.querySelector('.ai-chat-messages');
  if (!container) return;

  let block = container.querySelector('.ai-thinking-block.active') as HTMLElement | null;
  if (!block) {
    block = document.createElement('div');
    block.className = 'ai-thinking-block active';
    block.dataset.startedAt = String(Date.now());

    const details = document.createElement('details');
    details.className = 'ai-reasoning';
    details.open = true;

    const summary = document.createElement('summary');
    summary.innerHTML = `${thinkingIcon(12)} <span>${t('aiThinking')}</span>`;
    details.appendChild(summary);

    const pre = document.createElement('div');
    pre.className = 'ai-reasoning-text';
    details.appendChild(pre);

    block.appendChild(details);
    appendToRunGroup(container, block);
    sinkAgentPulse(instance);
  }

  scheduleFrame(pendingReasoningFrame, instance, () => {
    const active = container.querySelector('.ai-thinking-block.active');
    const textEl = active?.querySelector('.ai-reasoning-text');
    if (!textEl || !instance.reasoningBuffer) return;
    followStream(container, () => { textEl.textContent = sanitizeReasoning(instance.reasoningBuffer); });
  });
}

export function finalizeMessage(
  instance: AICapsuleInstance,
  fullText: string,
  deps: {
    addHistory: (inst: AICapsuleInstance, cmd: string, source: 'manual' | 'ai') => void;
    bindCommandButtons: (inst: AICapsuleInstance, container: Element) => void;
    saveConversation: (inst: AICapsuleInstance) => void;
  },
): void {
  instance.isStreaming = false;
  document.dispatchEvent(new CustomEvent('status-bar-ai', { detail: { active: false, key: instance.tabId } }));
  updateButtonHighlight(instance);
  hideAgentPulse(instance);

  collapseActiveThinking(instance);

  if (instance.reasoningBuffer) {
    const cleaned = sanitizeReasoning(instance.reasoningBuffer);
    if (cleaned) {
      instance.messages.push({ type: 'thinking', content: '', reasoning: cleaned, timestamp: Date.now() });
    }
    instance.reasoningBuffer = '';
  }

  if (!instance.streamMsgEl && fullText) {
    ensureStreamBubble(instance);
  }

  if (instance.streamMsgEl) {
    instance.streamMsgEl.classList.remove('streaming');
    const content = instance.streamMsgEl.querySelector('.ai-msg-content');
    if (content) {
      content.querySelector('.ai-stream-text')?.remove();
      content.querySelector('.ai-cursor')?.remove();
      if (fullText) {
        const mdWrapper = document.createElement('div');
        const addHistoryCb = (cmd: string) => deps.addHistory(instance, cmd, 'ai');
        mdWrapper.innerHTML = renderMarkdown(fullText, instance.sessionId, addHistoryCb, { retry: true });
        while (mdWrapper.firstChild) content.appendChild(mdWrapper.firstChild);
        deps.bindCommandButtons(instance, content);
      }
    }
    // What the run cost, as the provider reported it (cache hits included).
    const usage = instance.agent.getRunUsage?.();
    if (usage) {
      // A footnote on the reply's action row (copy / retry); full wording on hover.
      const lang = getLanguage() === 'zh' ? 'zh' : 'en';
      const line = document.createElement('span');
      line.className = 'ai-msg-usage';
      line.textContent = formatUsageShort(usage, lang);
      line.title = formatUsage(usage, lang);
      const actions = instance.streamMsgEl.querySelector('.ai-response-actions');
      if (actions) actions.appendChild(line);
      else {
        line.classList.add('ai-msg-usage-solo');
        instance.streamMsgEl.appendChild(line);
      }
    }
  }

  instance.streamMsgEl = null;
  instance.streamBuffer = '';

  if (fullText) {
    instance.messages.push({ type: 'assistant', content: fullText, timestamp: Date.now() });
  }
  deps.saveConversation(instance);

  const container = instance.chatPanel?.querySelector('.ai-chat-messages');
  // The run is over: fold its tool steps so the answer stays in view.
  collapseToolGroups(container);
  scrollChatToEnd(container);

  // Background notification: fire a system notification + dock bounce
  // when the agent finishes a turn and the window isn't focused.
  // notifyAgentComplete internally checks focus and throttles.
  notifyAgentComplete(fullText);
}

export function finalizeThinking(
  instance: AICapsuleInstance,
  text: string,
  deps: {
    addHistory: (inst: AICapsuleInstance, cmd: string, source: 'manual' | 'ai') => void;
    bindCommandButtons: (inst: AICapsuleInstance, container: Element) => void;
  },
): void {
  collapseActiveThinking(instance);

  const reasoning = instance.reasoningBuffer || undefined;
  if (reasoning || text) {
    instance.messages.push({ type: 'thinking', content: text, reasoning, timestamp: Date.now() });
  }
  instance.reasoningBuffer = '';

  if (instance.streamMsgEl) {
    instance.streamMsgEl.classList.remove('streaming');
    const content = instance.streamMsgEl.querySelector('.ai-msg-content');
    if (content) {
      content.querySelector('.ai-stream-text')?.remove();
      content.querySelector('.ai-cursor')?.remove();
      if (text) {
        const mdWrapper = document.createElement('div');
        const addHistoryCb = (cmd: string) => deps.addHistory(instance, cmd, 'ai');
        mdWrapper.innerHTML = renderMarkdown(text, instance.sessionId, addHistoryCb);
        while (mdWrapper.firstChild) content.appendChild(mdWrapper.firstChild);
        deps.bindCommandButtons(instance, content);
      }
    }
  } else if (text) {
    const bubble = ensureStreamBubble(instance);
    if (bubble) {
      bubble.classList.remove('streaming');
      const content = bubble.querySelector('.ai-msg-content');
      if (content) {
        content.querySelector('.ai-cursor')?.remove();
        const mdWrapper = document.createElement('div');
        const addHistoryCb = (cmd: string) => deps.addHistory(instance, cmd, 'ai');
        mdWrapper.innerHTML = renderMarkdown(text, instance.sessionId, addHistoryCb);
        while (mdWrapper.firstChild) content.appendChild(mdWrapper.firstChild);
        deps.bindCommandButtons(instance, content);
      }
    }
  }

  instance.streamMsgEl = null;
  instance.streamBuffer = '';

  const container = instance.chatPanel?.querySelector('.ai-chat-messages');
  scrollChatToEnd(container);
}

export function showError(instance: AICapsuleInstance, message: string): void {
  instance.isStreaming = false;
  document.dispatchEvent(new CustomEvent('status-bar-ai', { detail: { active: false, key: instance.tabId } }));
  updateButtonHighlight(instance);
  hideAgentPulse(instance);
  collapseActiveThinking(instance);

  if (!instance.streamMsgEl) {
    ensureStreamBubble(instance);
  }
  if (instance.streamMsgEl) {
    instance.streamMsgEl.classList.remove('streaming');
    const content = instance.streamMsgEl.querySelector('.ai-msg-content');
    if (content) {
      content.innerHTML = `<div class="ai-msg-error">${t('aiStreamError')}: ${escapeHtml(message)}</div>`;
    }
  }

  instance.streamMsgEl = null;
  instance.streamBuffer = '';
  instance.reasoningBuffer = '';

  // Background notification on error (throttled + focus-aware inside).
  notifyAgentError(message);
}

/** At the first message of a conversation, say which host notes the agent will see. */
export function announceHostNotes(instance: AICapsuleInstance): void {
  if (instance.messages.some((m) => m.type === 'user')) return;
  const notice = hostNotesLoadedNotice(instance.conversationHost ? conversationNotesKey(instance.conversationHost) : null);
  if (notice) appendSystemNotice(instance, notice);
}

export function appendSystemNotice(instance: AICapsuleInstance, text: string, tone: NoticeTone = 'info'): void {
  if (!instance.chatPanel) return;
  const container = instance.chatPanel.querySelector('.ai-chat-messages');
  if (!container) return;

  container.appendChild(buildSystemNotice(text, tone));
  scrollChatToEnd(container);

  instance.messages.push({ type: 'system', content: text, timestamp: Date.now(), ...(tone === 'warn' ? { tone } : {}) });
}

/**
 * Append a synthetic todo_write entry when the agent changed the plan
 * locally (no tool ran), so the board restored from history matches.
 * `result` is model-facing only — the todo_write tool card is hidden in
 * the UI (ai-capsule-tool-ui), the board reads `args` — so it stays
 * English like the retention prefix instead of going through i18n.
 */
function recordLocalPlanUpdate(instance: AICapsuleInstance, result: string): void {
  const planEntry = [...instance.messages].reverse().find(m => m.type === 'tool_call' && m.toolName === 'todo_write');
  if (planEntry?.type !== 'tool_call') return;
  const todos = instance.agent.getTodos();
  const recorded = Array.isArray(planEntry.args.todos) ? planEntry.args.todos as Array<{ status?: unknown }> : [];
  if (recorded.length === todos.length && recorded.every((r, i) => r?.status === todos[i].status)) return;
  instance.messages.push({
    type: 'tool_call', toolName: 'todo_write',
    args: { todos },
    result,
    isError: false,
    timestamp: Date.now(),
  });
}

export function buildAgentCallbacks(
  instance: AICapsuleInstance,
  deps: {
    addHistory: (inst: AICapsuleInstance, cmd: string, source: 'manual' | 'ai') => void;
    bindCommandButtons: (inst: AICapsuleInstance, container: Element) => void;
    saveConversation: (inst: AICapsuleInstance) => void;
    appendToolCallCard: (inst: AICapsuleInstance, toolName: string, args: Record<string, unknown>) => void;
    updateToolResultCard: (inst: AICapsuleInstance, toolName: string, result: string, isError: boolean) => void;
    updateToolResultImages?: (
      inst: AICapsuleInstance,
      toolName: string,
      images: Array<{ mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; data: string; label?: string }>,
    ) => void;
    showConfirmCard: (inst: AICapsuleInstance, toolName: string, args: Record<string, unknown>) => Promise<boolean | string>;
  },
): AgentCallbacks {
  const conversationId = instance.currentConversationId;
  const finalizeDeps = {
    addHistory: deps.addHistory,
    bindCommandButtons: deps.bindCommandButtons,
    saveConversation: deps.saveConversation,
  };
  const thinkingDeps = {
    addHistory: deps.addHistory,
    bindCommandButtons: deps.bindCommandButtons,
  };

  return {
    onToken: (token) => appendStreamToken(instance, token),
    onReasoning: (token) => appendReasoningToken(instance, token),
    onThinkingComplete: (text) => {
      finalizeThinking(instance, text, thinkingDeps);
    },
    onIterationStart: () => {
      instance.isStreaming = true;
      document.dispatchEvent(new CustomEvent('status-bar-ai', { detail: { active: true, key: instance.tabId } }));
      updateButtonHighlight(instance);
      showAgentPulse(instance);
      instance.streamBuffer = '';
      beginAssistantMessage(instance);
    },
    onToolCall: (toolName, args) => deps.appendToolCallCard(instance, toolName, args),
    onToolResult: (toolName, result, isError) => {
      deps.updateToolResultCard(instance, toolName, result, isError);
      // Persist after every tool step, not just at the end of the turn: a long
      // agent run interrupted by a crash or force-quit kept nothing otherwise.
      deps.saveConversation(instance);
    },
    onToolImages: (toolName, images) => deps.updateToolResultImages?.(instance, toolName, images),
    onConfirmRequired: (toolName, args) => deps.showConfirmCard(instance, toolName, args),
    onComplete: (fullText, experience) => {
      // The agent settles a plan step left in_progress when the run ends
      // with a reply; record that so a restored chat shows the same board.
      recordLocalPlanUpdate(instance, 'Local task-plan update after the run ended with a reply. No tool was executed for this update.');
      finalizeMessage(instance, fullText, finalizeDeps);
      const container = instance.chatPanel?.querySelector('.ai-chat-messages');
      if (!supportsHostMemory || !experience || !container) return;
      const card = experienceCard(experience, () => {
        const located = TabManager.locateSession(experience.sessionId);
        return !!located && located.tab.id === instance.tabId
          && instance.currentConversationId === conversationId
          && !!instance.conversationHost && conversationNotesKey(instance.conversationHost) === experience.key
          && hostNotesKeyForSession(experience.sessionId) === experience.key;
      });
      if (card) {
        container.append(card);
        scrollChatToEnd(container);
      }
    },
    onError: (err) => {
      instance.agent.interruptTodos();
      recordLocalPlanUpdate(instance, 'Local task-plan update after an error; unfinished tasks were not completed. No tool was executed for this update.');
      collapseToolGroups(instance.chatPanel?.querySelector('.ai-chat-messages'));
      showError(instance, err.message);
    },
    onAborted: (_steps) => {
      instance.agent.interruptTodos();
      recordLocalPlanUpdate(instance, 'Local task-plan update after interruption; unfinished tasks were not completed. No tool was executed for this update.');
      collapseActiveThinking(instance);
      instance.reasoningBuffer = '';
      if (instance.streamMsgEl && instance.streamBuffer) {
        finalizeMessage(instance, instance.streamBuffer, finalizeDeps);
      } else {
        collapseToolGroups(instance.chatPanel?.querySelector('.ai-chat-messages'));
        instance.isStreaming = false;
        document.dispatchEvent(new CustomEvent('status-bar-ai', { detail: { active: false, key: instance.tabId } }));
        updateButtonHighlight(instance);
        hideAgentPulse(instance);
        instance.streamMsgEl = null;
        instance.streamBuffer = '';
      }
      deps.saveConversation(instance);
    },
    onDegraded: (reason) => appendSystemNotice(instance, reason, 'warn'),

    onRetrying: (attempt, maxAttempts, _delayMs, reason) => {
      if (instance.streamMsgEl) {
        instance.streamMsgEl.remove();
        instance.streamMsgEl = null;
      }
      instance.streamBuffer = '';
      // The failed attempt's reasoning is replayed by the retry; drop it
      // so the thinking block doesn't show it twice.
      instance.chatPanel?.querySelector('.ai-chat-messages .ai-thinking-block.active')?.remove();
      instance.reasoningBuffer = '';

      const reasonText = reason === 'rate_limit'
        ? t('aiRateLimitRetry')
        : reason === 'network'
        ? t('aiNetworkRetry')
        : t('aiServerErrorRetry');
      appendSystemNotice(instance, `${reasonText} (${attempt}/${maxAttempts})`, 'warn');
    },
    onContextCompressed: (info) => {
      // Distinguish "we compressed proactively" from "the provider
      // rejected the request as too long and we rescued it".
      const label = info.reason === 'overflow'
        ? t('aiContextCompressedOverflow')
        : t('aiContextCompressed');
      appendSystemNotice(
        instance,
        `${label} (${info.beforeMessageCount} → ${info.afterMessageCount})`,
        info.reason === 'overflow' ? 'warn' : 'info',
      );
    },
    // NOTE: task-plan updates are delivered by the persistent listener
    // installed via attachPersistentTodoListener — not through this
    // callbacks surface. See ai-agent.ts#setTodoUpdateListener.
  };
}

/**
 * Install a persistent listener on the agent's TodoState so plan
 * changes from `clear()` (between turns) ALSO refresh the UI. The
 * listener calls back into the same renderTodoBoard the in-run
 * onTodoUpdate uses, so the board stays in sync regardless of which
 * code path mutated the plan. Idempotent — safe to call repeatedly.
 */
export function attachPersistentTodoListener(
  instance: AICapsuleInstance,
  renderTodoBoard: (inst: AICapsuleInstance, todos: import('./ai-tools-todo').TodoItem[]) => void,
): void {
  instance.agent.setTodoUpdateListener((todos) => {
    renderTodoBoard(instance, todos);
  });
}
