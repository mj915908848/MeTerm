import { TerminalReads } from './ai-terminal-context';
import { selfCheckMessage } from './ai-agent-retention';
import { RunStats, type Finish } from './ai-run-stats';
import { requestProfile, profileAllows, followUpProfile, type ToolProfile } from './ai-tool-profile';
// ─── AI Agent ─────────────────────────────────────────────────────
// Terminal-aware AI agent with Tool Use + Agentic Loop.
// Supports three trust levels (manual / semi-auto / full-auto) and
// degrades gracefully to chat-only mode for models without tool support.
//
// This file hosts the ToolAgent class itself.  Supporting logic lives
// in sibling modules:
//   - ai-agent-context.ts  : gatherContext / buildSystemPrompt / fixCodeBlocks
//   - ai-agent-errors.ts   : error classification + retry configs
//   - ai-agent-history.ts  : trimHistory / compressContext pure helpers

import {
  ChatMessage, StreamCallbacks, ToolCall, ToolSpec,
  createProvider, AIProviderConfig, AIProvider,
  resolveActiveModel,
} from './ai-provider';
import {
  ToolRegistry, buildToolContext, initializeTools, syncWebSearchTool, syncCommandHelpTool,
  TOKEN_BUDGET, injectShellHook,
  TodoState,
} from './ai-tools';
import type { TodoItem } from './ai-tools-todo';
import { TerminalRegistry } from './terminal';
import { loadSettings } from './themes';
import {
  gatherContext, buildSystemPrompt, fixCodeBlocks,
} from './ai-agent-context';
import { supportsHostMemory, supportsToolProfiles, supportsAgentStats, supportsAgentContext } from './app-state';
import { hostNotesKey } from './ai-host-notes';
import { ExperienceEvidence, experiencePrompt, splitLesson, streamAnswer, suggestionsEnabled, type ExperienceDraft } from './ai-experience';
import { createHistorySearchTool } from './ai-tools-history';
import { getSessionMeta } from './ai-agent-session-meta';
import {
  classifyError, calculateRetryDelay, RETRY_CONFIGS,
} from './ai-agent-errors';
import {
  trimHistory, compressContext, microCompact, shouldAutoCompact, estimateTextTokens,
} from './ai-agent-history';
import { buildRestoredMessages } from './ai-agent-restore';
import type { ConvEntry } from './ai-capsule-types';
import { type AgentEvent } from './ai-agent-events';
import { runAgentAsGenerator, type ImageAttachment } from './ai-agent-run';
import { DIAGNOSIS, diagnosisToolAllowed } from './ai-diagnosis';
import { resumeContent } from './ai-task-resume';
import { ToolRunGuard } from './ai-tool-guard';
import { validateToolArguments } from './ai-tool-arguments';
import { modelToolText } from './ai-tool-outcome';
import { runTools, type ToolExecResult } from './ai-tool-orchestrator';
import type { ToolHandler } from './ai-tools';
import { invoke } from '@tauri-apps/api/core';
import { localReadApprovalKey, resolveLocalToolPath, resolvePaneTarget } from './ai-tools-core';
import { hooks } from './ai-hooks';
import { summarizeOlderMessages, COMPACT_MAX_OUTPUT } from './ai-agent-compact';
import { abortableOperation } from './ai-abortable-operation';
import { isTerminalInterruption } from './ai-terminal-interruption';
import { resetAgentNotificationThrottle } from './ai-notifications';
import {
  decidePermission,
  requiresReadScopeConfirmation,
  effectivePermissionMode,
  mergePermissionRules,
  decideTerminalSubmitPermission,
  decidePromptAnswerPermission,
  type PermissionDecision,
  type PermissionMode,
  type PermissionRule,
} from './ai-permission-rules';
import { classifyTerminalInput, type TerminalSubmit } from './ai-terminal-submit';
import { diagnosisBlockedNotice, emptyReplyNotice, outputTruncatedNotice, stepLimitNotice, uncertainToolNotice, targetChangedNotice } from './ai-tool-i18n';
import {
  commandLooksMutating, newSelfCheckState, noteToolCall, resultLooksFailed, selfCheckNote, stepsLeftAfterReply,
} from './ai-self-check';

import { parseToolArguments } from './ai-provider-wire';
import { addUsage, type TokenUsage } from './ai-token-usage';
import { readShellInputState } from './ai-tools-command';
import { ensureRemoteOs } from './ai-host-facts';

// Re-exports for backward compatibility
export type { TerminalContext } from './ai-agent-context';
export { gatherContext } from './ai-agent-context';
export type { AgentEvent } from './ai-agent-events';

/** Tool rounds after which a run without a plan is asked to write one. */
const PLAN_OVERDUE_AFTER_ROUNDS = 4;
const PLAN_STALE_AFTER_ROUNDS = 3;

/** Appended to every refused tool call (see rule REFUSED ACTIONS). */
const REFUSAL_NOTE = 'This refusal is the user\'s decision: do not reach the same effect with another tool or command. Choose an approach that does not touch it, or ask the user.';

const SCOPED_READ_TOOLS = new Set(['read_file', 'grep_search', 'glob_search', 'list_directory']);
const TERMINAL_INPUT_TOOLS = new Set(['type_text', 'press_keys']);
const TERMINAL_WRITE_TOOLS = new Set(['run_command', 'type_text', 'press_keys']);

function terminalSessionFor(
  context: ReturnType<typeof buildToolContext>,
  args: Record<string, unknown>,
): string | null {
  const target = resolvePaneTarget(context, args.pane);
  return target.ok ? target.pane.sessionId : null;
}

/**
 * Tighten a type_text / press_keys decision when the call would submit
 * a line at a shell prompt: each submitted line is judged as a
 * run_command (rules + danger heuristic), and an unreadable line asks.
 */
function checkTerminalInput(
  toolName: string,
  args: Record<string, unknown>,
  base: PermissionDecision,
  context: ReturnType<typeof buildToolContext>,
  mode: PermissionMode,
  rules: PermissionRule[],
  commandHandler: ToolHandler | undefined,
): { perm: PermissionDecision; submit: TerminalSubmit } {
  const none = { perm: base, submit: { kind: 'none' } as TerminalSubmit };
  const sessionId = terminalSessionFor(context, args);
  if (!sessionId) return none;
  const state = readShellInputState(sessionId);
  if (state.kind === 'tui') return none;
  if (state.kind === 'prompt') {
    // The answer goes to the program, and only a risky-looking one is
    // escalated; show it as a submitted line only in that case.
    const { submit } = classifyTerminalInput(toolName, args, '');
    const perm = decidePromptAnswerPermission(base, submit, commandHandler, mode);
    return perm === base ? none : { perm, submit };
  }
  const { submit } = classifyTerminalInput(toolName, args, state.line);
  return {
    perm: decideTerminalSubmitPermission(base, submit, args.pane, commandHandler, mode, rules, context),
    submit,
  };
}

/** Args shown on the confirm card: the lines the keystrokes would run. */
function terminalConfirmArgs(args: Record<string, unknown>, submit: TerminalSubmit): Record<string, unknown> {
  if (submit.kind === 'none') return args;
  return { ...args, submittedCommands: submit.lines, submittedLineUnknown: submit.kind === 'unknown' };
}

type ReadScopePreflight =
  | { kind: 'safe'; canonicalPath: string }
  | { kind: 'confirmation-required'; canonicalPath?: string }
  | { kind: 'invalid'; reason: string };

async function preflightReadScopeConfirmation(
  toolName: string,
  args: Record<string, unknown>,
  context: ReturnType<typeof buildToolContext>,
): Promise<ReadScopePreflight | undefined> {
  if (!SCOPED_READ_TOOLS.has(toolName)) return undefined;

  const paneResult = toolName === 'read_file'
    ? {
      ok: true as const,
      pane: context.panes.find((pane) => pane.isDefaultTarget) ?? context.panes[0],
    }
    : resolvePaneTarget(context, args.pane);
  if (!paneResult.ok || !paneResult.pane) {
    return {
      kind: 'invalid',
      reason: paneResult.ok ? 'No terminal pane is available.' : paneResult.error,
    };
  }
  const pane = paneResult.pane;
  const isSSH = toolName === 'read_file' ? context.isSSH : pane.isSSH;
  if (isSSH) return { kind: 'confirmation-required' };

  const cwd = toolName === 'read_file' ? context.cwd : pane.cwd;
  const rawPath = toolName === 'glob_search' ? args.cwd : args.path;
  const requestedPath = typeof rawPath === 'string' && rawPath.trim()
    ? rawPath.trim()
    : toolName === 'read_file'
      ? ''
      : pane.cwd || '.';
  const localPath = resolveLocalToolPath(requestedPath, cwd);
  if (!localPath) {
    return {
      kind: 'invalid',
      reason: 'The local read path cannot be resolved because the terminal working directory is unavailable.',
    };
  }

  try {
    const result = await invoke<{ canonicalPath: string; requiresConfirmation: boolean }>(
      'agent_read_path_requires_confirmation',
      {
        path: localPath,
        workspaceRoot: cwd,
      },
    );
    return result.requiresConfirmation
      ? { kind: 'confirmation-required', canonicalPath: result.canonicalPath }
      : { kind: 'safe', canonicalPath: result.canonicalPath };
  } catch (error) {
    const reason = typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : 'The target is missing or inaccessible.';
    return { kind: 'invalid', reason: `Local read preflight failed: ${reason}` };
  }
}

function rememberAuthorizedReadPath(
  toolName: string,
  args: Record<string, unknown>,
  context: ReturnType<typeof buildToolContext>,
  canonicalPath: string | undefined,
): void {
  if (!canonicalPath || !SCOPED_READ_TOOLS.has(toolName) || !context.approvedReadPaths) return;

  const paneNumber = Number(args.pane);
  const pane = Number.isInteger(paneNumber) && paneNumber > 0
    ? context.panes.find((item) => item.paneNumber === paneNumber)
    : context.panes.find((item) => item.isDefaultTarget) ?? context.panes[0];
  if (Number.isInteger(paneNumber) && paneNumber > 0 && !pane) return;

  const rawPath = toolName === 'glob_search' ? args.cwd : args.path;
  const requested = typeof rawPath === 'string' && rawPath.trim()
    ? rawPath.trim()
    : toolName === 'read_file'
      ? ''
      : pane?.cwd ?? '';
  if (!requested) return;

  const cwd = toolName === 'read_file' ? context.cwd : pane?.cwd ?? context.cwd;
  const key = localReadApprovalKey(requested, cwd);
  if (key) context.approvedReadPaths.set(key, canonicalPath);
}

// ─── Agent Callbacks ────────────────────────────────────────────
// All fields except onToken/onComplete/onError are optional so that
// legacy callers (passing StreamCallbacks) still type-check.

export interface AgentCallbacks {
  /** Streaming text token from LLM. */
  onToken: (token: string) => void;
  /** Reasoning/thinking token — displayed in a distinct style (collapsible, dimmed). */
  onReasoning?: (token: string) => void;
  /** Agent completed (or reached max iterations). */
  onComplete: (fullText: string, experience?: ExperienceDraft, paused?: boolean) => void;
  /** Unrecoverable error. */
  onError: (error: Error) => void;

  // ── Agent-specific (optional) ──

  /**
   * A thinking segment has ended (LLM returned text before tool calls).
   * UI should finalize the current message bubble so tool cards appear after it.
   */
  onThinkingComplete?: (text: string) => void;
  /**
   * A new agentic iteration is starting. UI should prepare a fresh
   * assistant message bubble to receive the next round of streamed tokens.
   */
  onIterationStart?: () => void;
  /** About to call a tool. */
  onToolCall?: (toolName: string, args: Record<string, unknown>) => void;
  /** Tool finished executing. */
  onToolResult?: (toolName: string, result: string, isError: boolean) => void;
  /** Tool returned image attachments (e.g. read_screen). Fires AFTER onToolResult. */
  onToolImages?: (
    toolName: string,
    images: Array<{
      mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
      data: string;
      label?: string;
    }>,
  ) => void;
  /**
   * Confirmation required — resolve with:
   *   true   → approve and execute
   *   false  → reject (tell LLM user refused)
   *   string → execute with edited command
   */
  onConfirmRequired?: (
    toolName: string,
    args: Record<string, unknown>,
  ) => Promise<boolean | string>;
  /** Agent was aborted mid-execution. */
  onAborted?: (stepsCompleted: number) => void;
  /** Model degraded to chat mode (tools not supported). */
  onDegraded?: (reason: string) => void;

  // ── Error recovery (optional) ──

  /** LLM request failed, retrying after delay. */
  onRetrying?: (attempt: number, maxAttempts: number, delayMs: number, reason: string) => void;
  /**
   * Context was compressed to fit within model limits. Carries the
   * message counts on both sides so callers can surface how much was
   * folded away, and whether the provider forced it ('overflow').
   */
  onContextCompressed?: (info: {
    reason: 'auto' | 'overflow';
    beforeMessageCount: number;
    afterMessageCount: number;
  }) => void;
  // NOTE: task-plan changes (todo_write) are delivered via the
  // persistent listener installed with `setTodoUpdateListener`, not
  // through this callbacks surface. That way `agent.clear()` and
  // other out-of-run mutations also refresh the UI consistently.
}

// ─── Constants ──────────────────────────────────────────────────

const DEFAULT_MAX_ITERATIONS = 30;
/** Hard ceiling for `unlimited` mode (maxIterations === 0). Prevents
 *  runaway loops if the LLM falls into a degenerate tool-call cycle
 *  that the repeat-action detector doesn't catch. */
const ABSOLUTE_MAX_ITERATIONS = 200;
const MAX_CONSECUTIVE_ERRORS = 3;
const MAX_CONTEXT_COMPRESSIONS = 2;

// ─── ToolAgent (exported as AIAgent for backward compat) ────────

export class ToolAgent {
  private messages: ChatMessage[] = [];
  private abortController: AbortController | null = null;
  private compactController: AbortController | null = null;
  /** Estimated size of the last system prompt sent, for the compaction threshold. */
  private lastSystemPromptTokens = 0;
  /** Tokens the provider reported for the current (or last) run. */
  private runUsage: TokenUsage | null = null;
  private aborted = false;
  private toolRegistry: ToolRegistry;
  /** Once set to false (e.g. after a 400 from a non-tool model),
   *  subsequent turns of the SAME model use chat-only mode. The flag
   *  resets when the user switches to a different model (see runLoop's
   *  lastResolvedModel check) so a misdetected 400 on one model doesn't
   *  permanently degrade other models in the same conversation. */
  private toolsSupported = true;
  /** Model identifier resolved on the previous runLoop iteration. Used
   *  to detect a model switch and reset `toolsSupported`. */
  private lastResolvedModel = '';
  /** Messages injected by the user while the agent is working.
   *  Flushed into this.messages at the next iteration checkpoint. */
  private pendingUserMessages: string[] = [];
  /** Set of sessionIds for which we've already fired SessionStart. */
  private sessionStartEmitted = new Set<string>();
  /** Most recent sessionId this agent was driven with — used so clear()
   *  can emit SessionEnd with the right session. */
  private lastSessionId = '';
  /**
   * Persistent task plan maintained by the LLM via the `todo_write`
   * tool. The list is stored on the agent (not on individual tool
   * calls) so it survives across iterations and can be injected into
   * every system prompt without burning tool-call round-trips. The
   * agent installs an `onUpdate` listener that fans state changes
   * out to the active AgentCallbacks.
   */
  private todoState = new TodoState();

  constructor() {
    this.toolRegistry = initializeTools();
  }

  /** Read the current task plan (immutable copy). */
  getTodos(): TodoItem[] {
    return this.todoState.get();
  }

  interruptTodos(): void {
    this.todoState.interrupt();
  }

  /**
   * Persistent listener for task plan changes. Set by the UI once at
   * agent creation time so events fire even outside an active run
   * (e.g. when `clear()` empties the plan between turns).
   */
  setTodoUpdateListener(fn: ((todos: TodoItem[]) => void) | undefined): void {
    this.todoState.onUpdate = fn;
  }

  /**
   * User-attached files queued for the NEXT turn. These are files the
   * user dropped / picked in the chat capsule before hitting Send.
   * They live on disk at absolute paths (saved by
   * `agent_save_attachment`) and we surface them to the model via a
   * system-prompt block so it can read_file / upload_file them. The
   * list is injected on EVERY iteration of the current turn so the
   * model can re-check the attachments at any step, and then cleared
   * automatically once the turn finishes (see runLoop finally).
   */
  private pendingAttachments: Array<{ name: string; path: string; size: number; mimeType?: string }> = [];

  /** Set the attachments for the upcoming turn. Call before `send()`. */
  setPendingAttachments(
    atts: Array<{ name: string; path: string; size: number; mimeType?: string }>,
  ): void {
    this.pendingAttachments = atts.map((a) => ({ ...a }));
  }

  /** Read the current pending attachment list (immutable copy). */
  getPendingAttachments(): Array<{ name: string; path: string; size: number; mimeType?: string }> {
    return this.pendingAttachments.map((a) => ({ ...a }));
  }

  /** Render the pending-attachments block for the system prompt. Empty
   *  when no attachments are queued. */
  private renderAttachmentsBlock(): string {
    if (this.pendingAttachments.length === 0) return '';
    const fmtSize = (n: number) => {
      if (n < 1024) return `${n} B`;
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
      if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
      return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
    };
    const lines: string[] = [];
    lines.push('User attached the following local files for this turn:');
    for (let i = 0; i < this.pendingAttachments.length; i++) {
      const a = this.pendingAttachments[i];
      lines.push(`  ${i + 1}. ${a.name}  (${fmtSize(a.size)})  path=${a.path}`);
    }
    lines.push('');
    lines.push('You can feed these paths directly into upload_file (to ship them to a remote server), read_file (to inspect them), or run_command (e.g. `tar tzf <path>` to list an archive, `unzip -l <path>` to list a zip). The path is the canonical way to reference each attachment — do NOT ask the user to re-paste the file.');
    return lines.join('\n');
  }

  /**
   * Rehydrate the task plan from persisted conversation history.
   * Called by the UI during chat restore so the next system prompt
   * immediately reflects the plan that was in flight when the user
   * last closed the conversation. Bypasses the onUpdate listener
   * to avoid firing a redundant UI re-render (the caller already
   * rendered the board from the same source).
   */
  restoreTodos(items: TodoItem[]): void {
    const listener = this.todoState.onUpdate;
    this.todoState.onUpdate = undefined;
    try {
      this.todoState.set(items);
    } finally {
      this.todoState.onUpdate = listener;
    }
  }

  /**
   * Rehydrate the model context from a persisted conversation.
   *
   * Reopening a saved conversation clears the agent and then rebuilds the chat
   * panel, which used to leave the model with an empty history: the panel showed
   * the previous turns while the next request started from scratch. The UI calls
   * this right after `clear()` with the saved entries so the next turn continues
   * the previous work and still knows which operations already ran and what they
   * returned. See ai-agent-restore.ts for the entry → ChatMessage mapping.
   *
   * Callers must pass the entries in chronological order and must not have a run
   * in flight — this replaces `messages` wholesale.
   */
  restoreHistory(entries: readonly ConvEntry[]): void {
    this.abort();
    this.aborted = false;
    this.messages = buildRestoredMessages(entries);
    this.pendingUserMessages = [];
  }

  // ─── Public API ─────────────────────────────────────────────

  /**
   * Send a user message and run the agentic loop.
   *
   * @param userMessage Plain-text user prompt.
   * @param sessionId   Session id for terminal context.
   * @param callbacks   UI callbacks.
   * @param images      Optional attached images (paste / drop). If
   *                    provided, the user message is stored as a
   *                    ContentPart[] with text + image blocks so the
   *                    multimodal provider path kicks in.
   */
  send(
    userMessage: string,
    sessionId: string,
    callbacks: AgentCallbacks,
    images?: Array<{
      mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
      data: string;
      label?: string;
    }>,
  ): void {
    this.abort();
    this.aborted = false;

    // Do not resend the previous turn's approved raw history excerpts,
    // particularly after the user changes providers. Keep the tool pair.
    for (const message of this.messages) {
      if (message.role === 'tool' && message.name === 'search_history') {
        message.content = '[History excerpts omitted]';
      }
    }

    // Flush any pending injected messages to history first
    this.flushPendingMessages();

    const nextContent = getSessionMeta(sessionId).resumingTask
      ? resumeContent(this.messages, userMessage) : userMessage;
    // Remove all trailing orphaned user messages (from failed requests / injections)
    while (this.messages.length > 0 && this.messages[this.messages.length - 1].role === 'user') {
      this.messages.pop();
    }

    if (images && images.length > 0) {
      const parts: import('./ai-provider').ContentPart[] = [];
      if (userMessage) parts.push({ type: 'text', text: userMessage });
      for (const img of images) {
        parts.push({ type: 'image', mediaType: img.mediaType, data: img.data });
      }
      this.messages.push({ role: 'user', content: parts });
    } else {
      this.messages.push({ role: 'user', content: nextContent });
    }
    trimHistory(this.messages, supportsAgentContext);

    // Reset per-turn notification throttle so the first waiting /
    // complete event of this new turn will always fire.
    resetAgentNotificationThrottle();

    // Track the current sessionId so clear() can emit SessionEnd
    // with the right value.
    this.lastSessionId = sessionId;

    // Fire SessionStart once per sessionId, then UserPromptSubmit.
    if (!this.sessionStartEmitted.has(sessionId)) {
      this.sessionStartEmitted.add(sessionId);
      void hooks.emitSessionStart({ sessionId });
    }
    void hooks.emitUserPromptSubmit({ sessionId, prompt: userMessage });

    const profile = supportsToolProfiles && !images?.length && !this.pendingAttachments.length
      && !getSessionMeta(sessionId).resumingTask && !this.todoState.get().some(it => it.status === 'in_progress')
      ? requestProfile(userMessage) : 'full';
    this.runLoop(sessionId, callbacks, supportsHostMemory && userMessage.startsWith(DIAGNOSIS), profile).catch((e) => {
      callbacks.onError(e instanceof Error ? e : new Error(String(e)));
    });
  }

  /**
   * Inject a user message while the agent is actively working.
   */
  injectMessage(message: string): void {
    this.pendingUserMessages.push(message);
  }

  /**
   * Resume the agent after an error or interruption.
   */
  resume(
    sessionId: string,
    callbacks: AgentCallbacks,
  ): void {
    if (this.messages.length === 0) return;
    this.abort();
    this.aborted = false;

    this.runLoop(sessionId, callbacks).catch((e) => {
      callbacks.onError(e instanceof Error ? e : new Error(String(e)));
    });
  }

  /** Whether the agent has conversation state that can be resumed. */
  get canResume(): boolean {
    return this.messages.length > 0 && !this.isStreaming;
  }

  /** Cancel the current request / tool execution. Also cancels any
   *  in-flight SFTP transfers started by upload_file / download_file
   *  so they don't keep running in the background after the agent stops. */
  abort(): void {
    this.aborted = true;
    this.compactController?.abort();
    this.compactController = null;
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    // Best-effort cancel of any agent-initiated SFTP transfers that
    // are still in progress. Import is dynamic to avoid a circular dep.
    void import('./ai-tools-transfer').then(({ cancelAllAgentTransfers }) => {
      void cancelAllAgentTransfers();
    }).catch(() => {/* swallow */});
  }

  /** Clear conversation history and reset state. */
  clear(): void {
    this.abort();
    this.messages = [];
    this.pendingUserMessages = [];
    this.toolsSupported = true;
    this.lastResolvedModel = '';
    // Reset the persistent task plan — a fresh conversation should
    // never inherit todos from the previous one.
    this.todoState.clear();
    // Drop any queued attachments from the previous turn. We do NOT
    // unlink the underlying files here — that's the UI's job (via
    // `clearPendingAttachments(inst, deleteFiles=true)`) because only
    // the UI knows whether the user might want to re-upload them.
    this.pendingAttachments = [];
    const sid = this.lastSessionId;
    // Allow SessionStart to fire again on next send() for this session.
    if (sid) this.sessionStartEmitted.delete(sid);
    void hooks.emitSessionEnd({ sessionId: sid, reason: 'cleared' });
  }

  /** Get current conversation messages (excluding system prompt). */
  getMessages(): ChatMessage[] {
    return [...this.messages];
  }

  /** Whether a request is currently in progress. */
  get isStreaming(): boolean {
    return this.abortController !== null || this.compactController !== null;
  }

  get cancellationSignal(): AbortSignal | undefined {
    return this.abortController?.signal;
  }

  private completeAbortedToolBatch(calls: ToolCall[], callbacks: AgentCallbacks): void {
    const completed = new Set(this.messages.filter(m => m.role === 'tool').map(m => m.tool_call_id));
    for (const call of calls) {
      if (completed.has(call.id)) continue;
      const result = '[Execution aborted by user]';
      this.messages.push({ role: 'tool', tool_call_id: call.id, name: call.function.name, content: result });
      completed.add(call.id);
      callbacks.onToolResult?.(call.function.name, result, false);
    }
  }

  /** Token usage the provider reported for the current or most recent run, if any. */
  getRunUsage(): TokenUsage | null {
    return this.runUsage;
  }

  // ─── Pull-based async generator API ───────────────────────
  //
  // `run()` wraps the existing `runLoop()` and yields a typed stream
  // of AgentEvent values.  This is the preferred API for new callers —
  // it plays nicely with AbortSignal, allows structured consumption,
  // and matches the Claude-Code-style `query()` pattern.
  //
  // Implementation note: we convert the callback-driven runLoop into
  // a generator by routing callbacks into an AsyncEventQueue that the
  // generator drains. The queue is closed when runLoop resolves.

  /**
   * Run the agentic loop as a pull-based async generator.
   * Implementation lives in ai-agent-run.ts to keep this file
   * under the 1000-line cap. This method is a thin forwarder.
   */
  run(
    userMessage: string,
    sessionId: string,
    signal?: AbortSignal,
    images?: ImageAttachment[],
  ): AsyncGenerator<AgentEvent, void, void> {
    return runAgentAsGenerator(this, userMessage, sessionId, signal, images);
  }

  // ─── Core Agentic Loop ─────────────────────────────────────

  private async runLoop(
    sessionId: string,
    callbacks: AgentCallbacks,
    diagnosis = false,
    profile: ToolProfile = 'full',
  ): Promise<void> {
    this.runUsage = null;
    const stats = supportsAgentStats ? new RunStats() : undefined;
    let finish: Finish = 'error';
    const tracked: AgentCallbacks = {
      ...callbacks,
      onComplete: (...args) => {
        finish = args[2] ? 'limit' : 'complete';
        callbacks.onComplete(...args);
      },
      onAborted: steps => { finish = 'cancelled'; callbacks.onAborted?.(steps); },
    };
    try {
      await this.runAttempt(sessionId, tracked, diagnosis, profile, new ToolRunGuard(stats), stats);
    } finally {
      stats?.save(finish);
    }
  }

  private async runAttempt(
    sessionId: string, callbacks: AgentCallbacks, diagnosis: boolean, profile: ToolProfile,
    guard: ToolRunGuard, stats?: RunStats,
  ): Promise<void> {
    const settings = loadSettings();
    const resolved = resolveActiveModel(settings.aiProviders, settings.aiActiveModel);
    if (!resolved) {
      callbacks.onError(new Error('No AI provider configured'));
      return;
    }

    // Model switch → give the new model a fresh chance at tool use.
    // Without this, a 400 from a previous (broken) model that got
    // classified as "tool_unsupported" would silently disable tools
    // on every subsequent model in the same conversation, forcing
    // Qwen-family models to emit inline <tool_call> text instead of
    // native tool calls.
    if (this.lastResolvedModel !== resolved.model) {
      if (this.lastResolvedModel) this.toolsSupported = true;
      this.lastResolvedModel = resolved.model;
    }

    const providerConfig: AIProviderConfig = {
      providerId: resolved.entry.id,
      type: resolved.entry.type,
      hasApiKey: resolved.entry.hasApiKey,
      baseUrl: resolved.entry.baseUrl,
      model: resolved.model,
      maxTokens: settings.aiMaxTokens,
      temperature: settings.aiTemperature,
      enableThinking: settings.aiEnableThinking,
      thinkingBudget: settings.aiThinkingBudget,
    };

    const makeProvider = (config: AIProviderConfig) => {
      const provider = createProvider(config);
      return stats ? stats.track(provider, config.model) : provider;
    };

    const configuredMax: number = settings.aiAgentMaxIterations ?? DEFAULT_MAX_ITERATIONS;
    const maxIterations = configuredMax === 0 ? ABSOLUTE_MAX_ITERATIONS : configuredMax;

    // Pane excerpt lines for the system prompt's terminal context. This
    // was previously a hardcoded constant, which made the user-facing
    // aiContextLines setting a no-op. Both the capture (gatherContext)
    // and the rendering (buildSystemPrompt) read from here so the two
    // can never drift apart again.
    const contextLines: number =
      settings.aiContextLines ?? TOKEN_BUDGET.defaultContextLines;

    // Conversation-history budget feeding the compaction threshold. A
    // model's context window is shared by input and output, so this (the
    // input side) and aiMaxTokens (the output reservation) come off the
    // same budget. Previously BOTH sides were hardcoded — the window at
    // 128k and the output reservation at 4k — so the aiMaxTokens setting
    // had no effect on when history got compressed.
    const historyBudgetTokens: number = settings.aiHistoryBudgetTokens;

    // Sync web_search tool with current settings (user may have toggled SearXNG)
    syncWebSearchTool(this.toolRegistry);
    syncCommandHelpTool(this.toolRegistry);
    const runMeta = getSessionMeta(sessionId);
    const historyScope = runMeta.historyScope?.();
    const targetIsCurrent = runMeta.isTargetCurrent ?? (() => true);
    const stopIfTargetChanged = () => {
      if (targetIsCurrent()) return false;
      this.abortController = null;
      callbacks.onError(new Error(targetChangedNotice()));
      return true;
    };
    this.toolRegistry.unregister('search_history');
    if (historyScope) this.toolRegistry.register(createHistorySearchTool(historyScope));

    // Build tool specs only when tools are supported
    const useTools = this.toolsSupported;
    if (!diagnosis && supportsToolProfiles && effectivePermissionMode(settings) === 'plan') profile = 'plan';
    const selectTools = (): ToolSpec[] => useTools
      ? this.toolRegistry.getDefinitions().filter(d => diagnosis
        ? diagnosisToolAllowed(d.name, !!historyScope)
        : profileAllows(profile, d.name, this.toolRegistry.get(d.name)))
      : [];
    let toolSpecs = selectTools();
    const allowed = (name: string) => toolSpecs.some(tool => tool.name === name);

    const prepareTerminal = () => {
      if (!allowed('run_command')) return;
      const mt = TerminalRegistry.get(sessionId);
      if (mt && !mt.shellState.hookInjected) injectShellHook(sessionId);
    };
    prepareTerminal();

    // Remote OS for the pane list in the system prompt, looked up once per
    // session over SFTP (bounded wait, so a slow host cannot stall the run).
    if (!diagnosis && profile !== 'explain') await Promise.all(
      buildToolContext(sessionId).panes
        .filter((pane) => pane.isSSH)
        .map((pane) => ensureRemoteOs(pane.sessionId)),
    );

    // Sent on every call besides the history, so it counts against the
    // compaction threshold too.
    let toolSpecTokens = toolSpecs.length > 0 ? estimateTextTokens(JSON.stringify(toolSpecs)) : 0;

    let iteration = 0;
    let consecutiveErrors = 0;
    let llmRetryCount = 0;
    let contextCompressions = 0;
    const reads = supportsAgentContext ? new TerminalReads() : undefined;
    const selfCheck = newSelfCheckState();
    const evidence = new ExperienceEvidence();
    let evidenceSession: string | undefined;
    let mixedTargets = false;
    let planUpdatedAt = 0;

    // The persistent todo listener (installed via setTodoUpdateListener
    // by the UI) is the canonical sink for plan changes. We don't
    // touch it here — both in-run updates AND clear() updates flow
    // through the same listener so the UI stays consistent across
    // runs.

    // ── Loop (wrapped in try/finally to ensure agent mode cleanup) ──
    try {
    while (iteration < maxIterations) {
      if (this.aborted) {
        this.abortController = null;
        callbacks.onAborted?.(iteration);
        return;
      }
      iteration++;

      // A follow-up can change the task. Keep explicit mode constraints.
      if (this.pendingUserMessages.length && !diagnosis && followUpProfile(profile) !== profile) {
        profile = followUpProfile(profile);
        toolSpecs = selectTools();
        toolSpecTokens = estimateTextTokens(JSON.stringify(toolSpecs));
        prepareTerminal();
      }
      // Flush any user messages injected during previous iteration
      this.flushPendingMessages();

      // Signal UI: new iteration → prepare a fresh message bubble
      if (iteration > 1) {
        callbacks.onIterationStart?.();
      }

      // MicroCompact: truncate older tool outputs before every call.
      // Cheap, no model call, keeps the most recent 2 tool results intact.
      microCompact(this.messages, 800, 2, 8000, supportsAgentContext);
      let prepared = reads?.prepare(this.messages);

      // AutoCompact (preventive): if estimated tokens are over the
      // threshold, proactively shrink history before we hit a hard
      // context_overflow error.
      //
      // Strategy: try LLM-based summarization first (preserves more
      // signal), fall back to purely-local compressContext() on any
      // failure.  We only attempt LLM compaction at most twice per
      // run to avoid runaway retries.
      if (
        contextCompressions < MAX_CONTEXT_COMPRESSIONS &&
        shouldAutoCompact(
          prepared?.history ?? this.messages,
          historyBudgetTokens,
          settings.aiMaxTokens,
          toolSpecTokens + this.lastSystemPromptTokens,
        )
      ) {
        await hooks.emitPreCompact({
          sessionId,
          reason: 'auto',
          beforeMessageCount: this.messages.length,
        });
        if (this.aborted) {
          this.abortController = null;
          callbacks.onAborted?.(iteration);
          return;
        }

        let didLlmCompact = false;
        // Use a dedicated AbortController so the compact call is
        // cancellable even on iteration #1 where the main
        // this.abortController has not been created yet.  Wire it to
        // this.abort() via a short-lived listener.
        const compactCtl = new AbortController();
        this.compactController = compactCtl;
        const abortCompact = () => compactCtl.abort();
        if (this.abortController) {
          this.abortController.signal.addEventListener('abort', abortCompact, { once: true });
        }
        try {
          const compactConfig: AIProviderConfig = {
            ...providerConfig,
            maxTokens: Math.min(providerConfig.maxTokens, COMPACT_MAX_OUTPUT),
          };
          const compactProvider = makeProvider(compactConfig);
          const summarized = await summarizeOlderMessages(
            this.messages,
            compactProvider,
            compactCtl.signal,
            (usage) => { this.runUsage = addUsage(this.runUsage, usage); },
            supportsAgentContext,
          );
          if (summarized) {
            const beforeMessageCount = this.messages.length;
            this.messages = summarized;
            didLlmCompact = true;
            contextCompressions++;
            callbacks.onContextCompressed?.({
              reason: 'auto',
              beforeMessageCount,
              afterMessageCount: this.messages.length,
            });
          }
        } catch {
          // Swallow — fall through to local compression below.
        } finally {
          this.abortController?.signal.removeEventListener('abort', abortCompact);
          if (this.compactController === compactCtl) this.compactController = null;
        }

        // If the external signal (or this.aborted) fired during
        // summarization, bail out of the loop cleanly.
        if (this.aborted) {
          this.abortController = null;
          callbacks.onAborted?.(iteration);
          return;
        }

        if (!didLlmCompact) {
          // compressContext mutates the array in place, so sample the
          // length before calling it.
          const beforeMessageCount = this.messages.length;
          const compressed = compressContext(this.messages, supportsAgentContext);
          if (compressed) {
            contextCompressions++;
            callbacks.onContextCompressed?.({
              reason: 'auto',
              beforeMessageCount,
              afterMessageCount: this.messages.length,
            });
          }
        }
        prepared = reads?.prepare(this.messages);
      }

      // Refresh terminal context each iteration (captures latest
      // output + current pane topology). Pane closure notices are
      // consumed (flushed) here so each notice surfaces EXACTLY ONCE
      // — the next iteration will see an empty list for them.
      if (stopIfTargetChanged()) return;
      const meta = runMeta;
      const closureNotices = diagnosis || profile === 'explain' ? [] : meta.consumeClosureNotices();
      const ctx = gatherContext(sessionId, contextLines, {
        targetPaneNumber: meta.targetPaneNumber,
        closureNotices, diagnosis: diagnosis || profile === 'explain', reads: prepared?.latest,
      });
      const hasTools = useTools && toolSpecs.length > 0;
      const systemPrompt = buildSystemPrompt(ctx, hasTools, {
        diagnosis, profile,
        memoryKey: meta.memoryKey,
        // A plan finished in an earlier request is history, not context for
        // this one; the board keeps showing it, the prompt drops it.
        todoBlock: planUpdatedAt > 0 || this.todoState.get().some((it) => it.status !== 'completed')
          ? this.todoState.renderForSystemPrompt()
          : '',
        attachmentsBlock: this.renderAttachmentsBlock(),
        contextLines,
        // Models skip todo_write on tasks that look like a series of
        // lookups; after four tool rounds without a plan, ask for one.
        // A plan left over from an earlier request (nothing in progress, not
        // touched this run) does not count as a plan for this one.
        planOverdue: hasTools && iteration > PLAN_OVERDUE_AFTER_ROUNDS && planUpdatedAt === 0
          && !this.todoState.get().some((it) => it.status === 'in_progress'),
        // ...and models that have one tick everything off at the very end;
        // after three rounds without touching an active plan, remind them.
        // A plan left over from an earlier request has no in_progress item
        // (settleAfterReply / interrupt), so an unrelated task is not nagged.
        planStale: hasTools && iteration - planUpdatedAt > PLAN_STALE_AFTER_ROUNDS
          && this.todoState.get().some((it) => it.status === 'in_progress'),
      });

      const target = ctx.panes.find(p => p.paneNumber === meta.targetPaneNumber);
      const lessonTarget = !diagnosis && profile === 'full' && hasTools && supportsHostMemory && !mixedTargets && target && meta.memoryKey
        && target.sessionId === evidenceSession && hostNotesKey(target.isSSH, target.serverInfo) === meta.memoryKey
        && evidence.canSuggest(selfCheck.unverifiedChange) && !stepsLeftAfterReply(this.todoState.get()).length
        && suggestionsEnabled() ? { key: meta.memoryKey, sessionId: target.sessionId } : undefined;
      if (lessonTarget) systemPrompt.text += experiencePrompt;
      this.lastSystemPromptTokens = estimateTextTokens(systemPrompt.text);

      const fullMessages: ChatMessage[] = [
        { role: 'system', content: systemPrompt.text, stablePrefixChars: systemPrompt.stablePrefixChars },
        ...(prepared?.history ?? this.messages),
      ];

      const provider = makeProvider(providerConfig);
      this.abortController = new AbortController();

      try {
        // ── Call LLM ──
        const response = await this.callLLM(
          provider,
          fullMessages,
          hasTools ? toolSpecs : undefined,
          lessonTarget ? { ...callbacks, onToken: streamAnswer(token => callbacks.onToken(token)) } : callbacks,
          this.abortController.signal,
        );

        this.runUsage = addUsage(this.runUsage, response.usage);

        // Reset retry counter on success
        llmRetryCount = 0;

        if (response.truncated && !this.aborted) {
          callbacks.onDegraded?.(outputTruncatedNotice());
        }

        if (this.aborted) {
          this.abortController = null;
          callbacks.onAborted?.(iteration);
          return;
        }

        if (stopIfTargetChanged()) return;

        // Providers may return calls outside their declared tool list.
        // Reject the entire response before recording or dispatching any call.
        if (diagnosis && response.toolCalls?.some(call => !allowed(call.function.name))) {
          this.abortController = null;
          callbacks.onError(new Error(diagnosisBlockedNotice()));
          return;
        }

        // ── No tool calls → fix code blocks, then done ──
        // Only the tool-less prompt asks for one command per bash block;
        // an agent report may hold heredocs, loops or config snippets, which
        // splitting line by line would break.
        if (!response.toolCalls || response.toolCalls.length === 0) {
          const { answer, lesson } = lessonTarget ? splitLesson(response.text) : { answer: response.text };
          const fixed = hasTools ? answer : fixCodeBlocks(answer);
          this.messages.push({
            role: 'assistant',
            content: fixed,
            ...(response.reasoning ? { reasoning_content: response.reasoning } : {}),
            ...(response.anthropicContent && answer === response.text ? { anthropic_content: response.anthropicContent } : {}),
          });

          // If user injected messages while we were streaming,
          // finalize this response and continue the loop so the LLM
          // can perceive and react to the new messages. This must not
          // go through onComplete: that ends the run for the UI, which
          // would then drop everything the next iteration streams.
          if (this.pendingUserMessages.length > 0) {
            callbacks.onThinkingComplete?.(fixed);
            continue;
          }

          // One self-check pass when the plan is unfinished or the last
          // change was never verified (see ai-self-check.ts).
          const checkNote = !diagnosis && profile !== 'explain' && useTools
            ? selfCheckNote(selfCheck, stepsLeftAfterReply(this.todoState.get()), fixed, iteration < maxIterations - 1)
            : null;
          if (checkNote) {
            selfCheck.nudged = true;
            callbacks.onThinkingComplete?.(fixed);
            this.messages.push(selfCheckMessage(checkNote));
            continue;
          }

          if (!fixed.trim()) callbacks.onDegraded?.(emptyReplyNotice());
          if (!diagnosis) this.todoState.settleAfterReply();
          this.abortController = null;
          const draft = lessonTarget && lesson && !response.truncated && suggestionsEnabled()
            ? { ...lessonTarget, text: lesson } : undefined;
          callbacks.onComplete(fixed, draft);
          return;
        }

        // ── Finalize the thinking text before showing tool cards ──
        // Always call even when text is empty — this removes the blinking
        // cursor from the streaming message bubble.
        callbacks.onThinkingComplete?.(response.text);

        // ── Store assistant message with tool calls ──
        // reasoning_content MUST be preserved for thinking-mode providers
        // (Qwen3, DeepSeek-R1) — the next turn echoes it back to the API.
        this.messages.push({
          role: 'assistant',
          content: response.text || '',
          tool_calls: response.toolCalls,
          ...(response.reasoning ? { reasoning_content: response.reasoning } : {}),
          ...(response.anthropicContent ? { anthropic_content: response.anthropicContent } : {}),
        });

        // ── Execute tool calls (orchestrated: concurrent-safe run in
        //    parallel, unsafe run serially; confirmations are resolved
        //    up-front, serially, because the UI can only prompt once at
        //    a time) ──
        const toolCtx = buildToolContext(sessionId);
        toolCtx.resumingTask = meta.resumingTask;
        toolCtx.recordFileChange = meta.recordFileChange;
        toolCtx.memoryPaneNumber = meta.targetPaneNumber;
        toolCtx.memoryKey = meta.memoryKey;
        toolCtx.memoryRevision = systemPrompt.memoryRevision;
        toolCtx.memoryCurrent = () => {
          if (!targetIsCurrent()) return false;
          const live = getSessionMeta(sessionId);
          return live.memoryKey === meta.memoryKey && live.targetPaneNumber === meta.targetPaneNumber;
        };
        // Attach the current abort signal so long-wait tools
        // (wait_for_user_input / watch_terminal) can unblock when
        // the user cancels the run.
        toolCtx.abortSignal = this.abortController?.signal;
        // Forward the agent's persistent todo state into every tool
        // call. The `todo_write` tool reads/writes through this ref;
        // any successful write fires the onUpdate listener installed
        // above, which forwards into callbacks.onTodoUpdate.
        toolCtx.todoState = this.todoState;
        const settingsForTools = loadSettings();
        // Read live each iteration so the user can switch the mode mid-run.
        const permMode: PermissionMode = effectivePermissionMode(settingsForTools);
        const permRules: PermissionRule[] = mergePermissionRules(
          settingsForTools.aiPermissionRules as PermissionRule[] | undefined,
        );

        // Pass 1 (serial): notify UI + resolve confirmations + emit
        // PreToolUse hook + consult permission rules. Builds a map from
        // call id → decision.
        type Decision =
          | { kind: 'run'; args: Record<string, unknown>; recheckTerminal?: boolean }
          | { kind: 'reject'; message: string };
        const decisions = new Map<string, Decision>();
        // Terminals an earlier call in this batch writes to. Their state
        // (shell prompt, TUI, question) is only known once that call ran.
        const terminalsWritten = new Set<string>();

        for (const toolCall of response.toolCalls) {
          if (this.aborted) {
            this.completeAbortedToolBatch(response.toolCalls, callbacks);
            this.abortController = null;
            callbacks.onAborted?.(iteration);
            return;
          }

          if (!allowed(toolCall.function.name)) {
            callbacks.onToolCall?.(toolCall.function.name, {});
            decisions.set(toolCall.id, { kind: 'reject', message: 'Tool unavailable for this task. Use only the supplied tools and respect the task limits.' });
            continue;
          }
          const handler = this.toolRegistry.get(toolCall.function.name);
          if (!handler) {
            decisions.set(toolCall.id, {
              kind: 'reject',
              message: `Unknown tool "${toolCall.function.name}"`,
            });
            continue;
          }

          const parsedArgs = parseToolArguments(toolCall.function.arguments);
          if (!parsedArgs.ok) {
            // Running a call with made-up empty arguments hides the real
            // problem (often a reply cut off by the token limit) from
            // the model; tell it instead.
            callbacks.onToolCall?.(toolCall.function.name, {});
            decisions.set(toolCall.id, {
              kind: 'reject',
              message: `${parsedArgs.error} The call was not run.${response.truncated
                ? ' The reply hit the output-token limit, so the arguments were cut off; split the work into smaller steps.'
                : ' Call the tool again with complete, valid JSON arguments.'}`,
            });
            continue;
          }
          let args: Record<string, unknown> = parsedArgs.args;
          const invalid = validateToolArguments(handler.definition, args);
          if (invalid) {
            callbacks.onToolCall?.(toolCall.function.name, {});
            decisions.set(toolCall.id, { kind: 'reject', message: invalid });
            continue;
          }

          // PreToolUse hook (in-process) — may deny or mutate args.
          const hookResult = await hooks.emitPreToolUse({
            sessionId,
            toolCall,
            args,
          });
          if (hookResult.deny) {
            decisions.set(toolCall.id, {
              kind: 'reject',
              message: hookResult.deny.reason,
            });
            callbacks.onToolCall?.(toolCall.function.name, args);
            continue;
          }
          if (hookResult.replaceArgs) {
            args = hookResult.replaceArgs;
            const invalidReplacement = validateToolArguments(handler.definition, args);
            if (invalidReplacement) {
              callbacks.onToolCall?.(toolCall.function.name, {});
              decisions.set(toolCall.id, { kind: 'reject', message: invalidReplacement });
              continue;
            }
          }

          if (profile === 'inspect' && toolCall.function.name === 'run_command'
            && commandLooksMutating(String(args.command))) {
            callbacks.onToolCall?.(toolCall.function.name, args);
            decisions.set(toolCall.id, { kind: 'reject', message: 'Inspection only. Choose a read-only check.' });
            continue;
          }

          // Notify UI about this tool call (for card rendering).
          callbacks.onToolCall?.(toolCall.function.name, args);

          const readScopePreflight = await preflightReadScopeConfirmation(
            toolCall.function.name,
            args,
            toolCtx,
          );
          if (readScopePreflight?.kind === 'invalid') {
            decisions.set(toolCall.id, {
              kind: 'reject',
              message: readScopePreflight.reason,
            });
            continue;
          }
          const readScopeConfirmation = readScopePreflight?.kind === 'confirmation-required';

          // Permission decision via mode + rules + handler heuristic.
          let perm = decidePermission(
            toolCall.function.name,
            args,
            handler,
            permMode,
            permRules,
            toolCtx,
            readScopeConfirmation,
          );
          // Keystrokes that submit a shell line are judged like run_command.
          let terminalSubmit: TerminalSubmit = { kind: 'none' };
          let recheckTerminal = false;
          const writtenSession = TERMINAL_WRITE_TOOLS.has(toolCall.function.name)
            ? terminalSessionFor(toolCtx, args)
            : null;
          if (TERMINAL_INPUT_TOOLS.has(toolCall.function.name)) {
            if (writtenSession && terminalsWritten.has(writtenSession)) {
              recheckTerminal = perm.kind === 'allow';
            } else {
              ({ perm, submit: terminalSubmit } = checkTerminalInput(
                toolCall.function.name, args, perm, toolCtx, permMode, permRules,
                this.toolRegistry.get('run_command'),
              ));
            }
          }
          if (writtenSession) terminalsWritten.add(writtenSession);
          // Resume never inherits silent approval for mutations. Deferred
          // terminal submissions still need their live line checked in pass 2.
          if (toolCtx.resumingTask && perm.kind === 'allow' && !recheckTerminal
            && (!handler.isConcurrencySafe || args.sudo === true)
            && !['todo_write', 'watch_terminal', 'wait_for_user_input'].includes(toolCall.function.name)) {
            perm = { kind: 'ask' };
          }
          if (perm.kind === 'deny') {
            decisions.set(toolCall.id, { kind: 'reject', message: perm.reason });
            continue;
          }
          if (perm.kind === 'allow') {
            const allowScopeBypass = permMode === 'acceptAll'
              || permMode === 'bypass'
              || (readScopeConfirmation ?? requiresReadScopeConfirmation(toolCall.function.name, args, toolCtx));
            rememberAuthorizedReadPath(
              toolCall.function.name,
              args,
              toolCtx,
              allowScopeBypass ? readScopePreflight?.canonicalPath : undefined,
            );
            decisions.set(toolCall.id, { kind: 'run', args, recheckTerminal });
            continue;
          }

          // perm.kind === 'ask' → prompt the user.
          if (!callbacks.onConfirmRequired) {
            decisions.set(toolCall.id, {
              kind: 'reject',
              message: 'User confirmation required but no handler available.',
            });
            continue;
          }
          let approved: boolean | string;
          // `abortSignal` is optional on ToolContext (see ai-tools-core.ts). The
          // runLoop always attaches one right before tool execution, but headless
          // and test drivers may not, so branch on it instead of asserting.
          const confirmSignal = toolCtx.abortSignal;
          try {
            approved = confirmSignal
              ? await abortableOperation<boolean | string>(confirmSignal, (resolve, reject) => {
                  callbacks.onConfirmRequired!(toolCall.function.name, terminalConfirmArgs(args, terminalSubmit)).then(resolve, reject);
                })
              : await callbacks.onConfirmRequired!(toolCall.function.name, terminalConfirmArgs(args, terminalSubmit));
          } catch (error) {
            if (this.aborted) break;
            throw error;
          }
          if (approved === false) {
            decisions.set(toolCall.id, {
              kind: 'reject',
              message: 'User rejected this action.',
            });
            continue;
          }
          if (typeof approved === 'string') {
            const approvedArgs = { ...args, command: approved };
            const approvedToolCall: ToolCall = {
              ...toolCall,
              function: {
                ...toolCall.function,
                arguments: JSON.stringify(approvedArgs),
              },
            };
            const approvedHook = await hooks.emitPreToolUse({
              sessionId,
              toolCall: approvedToolCall,
              args: approvedArgs,
            });
            if (approvedHook.deny) {
              decisions.set(toolCall.id, {
                kind: 'reject',
                message: approvedHook.deny.reason,
              });
              continue;
            }
            // A hook that changes the command after the confirmation would
            // make the executed command differ from what the user approved.
            if (approvedHook.replaceArgs
              && JSON.stringify(approvedHook.replaceArgs) !== JSON.stringify(approvedArgs)) {
              decisions.set(toolCall.id, {
                kind: 'reject',
                message: 'A pre-tool hook changed the approved command. Review and approve the final command again.',
              });
              continue;
            }
            const finalArgs = approvedHook.replaceArgs ?? approvedArgs;
            const invalidFinal = validateToolArguments(handler.definition, finalArgs);
            if (invalidFinal) {
              decisions.set(toolCall.id, { kind: 'reject', message: invalidFinal });
              continue;
            }
            const finalPermission = decidePermission(
              toolCall.function.name,
              finalArgs,
              handler,
              permMode,
              permRules,
              toolCtx,
            );
            if (finalPermission.kind === 'deny') {
              decisions.set(toolCall.id, { kind: 'reject', message: finalPermission.reason });
              continue;
            }
            decisions.set(toolCall.id, {
              kind: 'run',
              args: finalArgs,
            });
            continue;
          }
          // approved === true
          rememberAuthorizedReadPath(
            toolCall.function.name,
            args,
            toolCtx,
            readScopePreflight?.canonicalPath,
          );
          decisions.set(toolCall.id, { kind: 'run', args });
        }

        if (this.aborted) {
          this.completeAbortedToolBatch(response.toolCalls, callbacks);
          this.abortController = null;
          callbacks.onAborted?.(iteration);
          return;
        }

        // Pass 2: run the approved tool calls through the orchestrator.
        // Rejected calls get a synthetic result without touching any handler.
        let uncertainTool = '';
        const results: ToolExecResult[] = await runTools(
          response.toolCalls,
          (name) => this.toolRegistry.get(name),
          async (toolCall, handler) => {
            const decision = decisions.get(toolCall.id);
            const rejected = (reason: string) => {
              void hooks.emitToolRejected({
                sessionId,
                toolName: toolCall.function.name,
                callId: toolCall.id,
                rawArgs: toolCall.function.arguments,
                reason,
              });
              // Rejected tools are flagged as errors so the LLM doesn't misinterpret the denial as a success.
              // The note sits on the result itself, where the model decides what to do next.
              return { result: `${reason} ${REFUSAL_NOTE}`, isError: true };
            };
            if (!decision || decision.kind === 'reject') {
              return rejected(decision?.kind === 'reject' ? decision.message : 'No decision');
            }
            if (decision.recheckTerminal) {
              // An earlier call in this batch changed this terminal; judge
              // the keystrokes against its live state right before writing.
              const check = checkTerminalInput(
                toolCall.function.name, decision.args, { kind: 'allow' }, toolCtx, permMode, permRules,
                this.toolRegistry.get('run_command'),
              );
              if (check.perm.kind === 'deny') return rejected(check.perm.reason);
              if (check.perm.kind === 'ask' || toolCtx.resumingTask) {
                if (!callbacks.onConfirmRequired) {
                  return rejected('User confirmation required but no handler available.');
                }
                const confirmArgs = terminalConfirmArgs(decision.args, check.submit);
                const confirmSignal = toolCtx.abortSignal;
                const approved = confirmSignal
                  ? await abortableOperation<boolean | string>(confirmSignal, (resolve, reject) => {
                      callbacks.onConfirmRequired!(toolCall.function.name, confirmArgs).then(resolve, reject);
                    }).catch(() => false)
                  : await callbacks.onConfirmRequired(toolCall.function.name, confirmArgs);
                if (approved === false) return rejected('User rejected this action.');
              }
            }
            // Approval can outlive the pane it was granted for.
            if (!targetIsCurrent()) return rejected(targetChangedNotice());
            if (supportsHostMemory && toolCall.function.name !== 'todo_write') {
              const sid = terminalSessionFor(toolCtx, decision.args);
              if (!sid || (evidenceSession && evidenceSession !== sid)) mixedTargets = true;
              else evidenceSession = sid;
            }
            const started = Date.now();
            const resolved = terminalSessionFor(toolCtx, decision.args);
            if (!resolved && decision.args.pane != null) return rejected('Requested pane is unavailable. Ask for a new target.');
            const session = resolved ?? sessionId;
            if (profile === 'inspect' && toolCall.function.name === 'run_command'
              && commandLooksMutating(String(decision.args.command))) {
              return rejected('The request is for inspection only. Choose a read-only check.');
            }
            const out = await guard.execute(handler, decision.args, toolCtx, session, iteration);
            if (out.uncertain) uncertainTool = toolCall.function.name;
            // Confirmation is the read/write classifier, but it also asks for
            // compound or sudo read-only commands, so look at the command too.
            const changes = (handler as ToolHandler).requiresConfirm(decision.args)
              && (toolCall.function.name !== 'run_command' || commandLooksMutating(String(decision.args.command ?? '')));
            noteToolCall(selfCheck, toolCall.function.name, changes, out.status !== 'success');
            if (toolCall.function.name === 'todo_write' && !out.isError) planUpdatedAt = iteration;

            // PostToolUse hook — fire-and-forget. Flatten multimodal
            // results to text for the audit log (image bytes never go
            // into the hook payload).
            const resultForHook = typeof out.result === 'string'
              ? out.result
              : `${out.result.text} [+${out.result.images.length} image(s)]`;
            void hooks.emitPostToolUse({
              sessionId,
              toolName: toolCall.function.name,
              callId: toolCall.id,
              args: decision.args,
              result: resultForHook,
              isError: out.isError,
              durationMs: Date.now() - started,
            });
            return out;
          },
          () => this.aborted || !!uncertainTool,
          () => uncertainTool ? 'Skipped because a previous tool has an unknown outcome.' : 'Execution aborted by user',
        );

        let terminalInterrupted = false;
        let tooManyToolErrors = false;
        // Pass 3: drain results in order — update message history + UI.
        for (const r of results) {
          // Normalize the tool result into the ChatMessage.content shape.
          // Text-only: store as string (classic path).
          // Multimodal: store as ContentPart[] so the provider can
          // translate it to the native image format when serializing.
          let normalizedContent: ChatMessage['content'];
          let uiText: string;
          let uiImages: Array<{ mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; data: string; label?: string }> | undefined;
          if (typeof r.result === 'string') {
            normalizedContent = modelToolText(r.result, r.isError);
            uiText = r.result;
          } else {
            // Multimodal: build a ContentPart[] with text + image blocks.
            const parts: import('./ai-provider').ContentPart[] = [];
            if (r.result.text) parts.push({ type: 'text', text: r.result.text });
            for (const img of r.result.images) {
              parts.push({ type: 'image', mediaType: img.mediaType, data: img.data });
            }
            normalizedContent = parts.length > 0 ? parts : (r.isError ? 'Error' : 'OK');
            uiText = r.result.text;
            uiImages = r.result.images;
          }

          this.messages.push({
            role: 'tool',
            tool_call_id: r.callId,
            name: r.toolName,
            content: normalizedContent,
          });
          if (r.toolName === 'read_terminal' && !r.isError && reads) {
            const decision = decisions.get(r.callId);
            const source = decision?.kind === 'run' && terminalSessionFor(toolCtx, decision.args);
            if (source) reads.record(this.messages[this.messages.length - 1], source);
          }
          // UI callback: text + optional images attached via onToolImages.
          evidence.observe(r.toolName, uiText, r.isError || resultLooksFailed(uiText, r.toolName));
          callbacks.onToolResult?.(r.toolName, uiText, r.isError);
          terminalInterrupted ||= isTerminalInterruption(r.toolName, uiText);
          if (uiImages && uiImages.length > 0) {
            callbacks.onToolImages?.(r.toolName, uiImages);
          }

          if (r.isError) {
            consecutiveErrors++;
            if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
              tooManyToolErrors = true;
            }
          } else {
            consecutiveErrors = 0;
          }
        }

        // Every tool call above has a result before reporting an early stop.
        if (this.aborted) {
          this.abortController = null;
          callbacks.onAborted?.(iteration);
          return;
        }
        if (uncertainTool) {
          this.abortController = null;
          callbacks.onError(new Error(uncertainToolNotice(uncertainTool)));
          return;
        }
        if (tooManyToolErrors) {
          this.abortController = null;
          callbacks.onError(new Error('Too many consecutive tool errors. Please check and retry.'));
          return;
        }

        if (terminalInterrupted) {
          this.abort();
          callbacks.onAborted?.(iteration);
          return;
        }

        // Tool calls handled — loop back to call LLM again with results

      } catch (e) {
        const err = e as Error;
        const errorInfo = classifyError(err);

        // ── AbortError ──
        if (errorInfo.category === 'abort') {
          this.abortController = null;
          callbacks.onAborted?.(iteration);
          return;
        }

        // ── Tool-use unsupported → degrade to chat mode ──
        if (errorInfo.category === 'tool_unsupported' && toolSpecs.length > 0) {
          this.toolsSupported = false;
          callbacks.onDegraded?.(
            'Current model does not support tool use. Falling back to chat mode.',
          );
          this.abortController = null;
          // Restart loop — user message is still in this.messages
          return this.runAttempt(sessionId, callbacks, diagnosis, profile, guard, stats);
        }

        // ── Context overflow → compress and retry ──
        if (errorInfo.category === 'context_overflow') {
          if (contextCompressions < MAX_CONTEXT_COMPRESSIONS) {
            // compressContext mutates the array in place, so sample the
            // length before calling it.
            const beforeMessageCount = this.messages.length;
            const compressed = compressContext(this.messages, supportsAgentContext);
            if (compressed) {
              contextCompressions++;
              callbacks.onContextCompressed?.({
                reason: 'overflow',
                beforeMessageCount,
                afterMessageCount: this.messages.length,
              });
              iteration--; // Retry same iteration
              continue;
            }
          }
          // Compression exhausted or nothing to compress
          this.abortController = null;
          callbacks.onError(err);
          return;
        }

        // ── Rate limit (4xx) → exponential backoff retry ──
        if (errorInfo.category === 'rate_limit') {
          const config = RETRY_CONFIGS.rate_limit;
          if (llmRetryCount < config.maxAttempts) {
            const delay = calculateRetryDelay(config, llmRetryCount);
            callbacks.onRetrying?.(llmRetryCount + 1, config.maxAttempts, delay, 'rate_limit');
            const ok = await this.sleepWithAbortCheck(delay);
            if (!ok) {
              this.abortController = null;
              callbacks.onAborted?.(iteration);
              return;
            }
            llmRetryCount++;
            iteration--; // Retry same iteration
            continue;
          }
          // Max retries exceeded
          this.abortController = null;
          callbacks.onError(err);
          return;
        }

        // ── Server error (5xx) → pause + auto-retry with longer intervals ──
        if (errorInfo.category === 'server_error') {
          const config = RETRY_CONFIGS.server_error;
          if (llmRetryCount < config.maxAttempts) {
            const delay = calculateRetryDelay(config, llmRetryCount);
            callbacks.onRetrying?.(llmRetryCount + 1, config.maxAttempts, delay, 'server_error');
            const ok = await this.sleepWithAbortCheck(delay);
            if (!ok) {
              this.abortController = null;
              callbacks.onAborted?.(iteration);
              return;
            }
            llmRetryCount++;
            iteration--; // Retry same iteration
            continue;
          }
          // Max retries exceeded — keep conversation state for manual resume
          this.abortController = null;
          callbacks.onError(err);
          return;
        }

        // ── Network blip (DNS / TCP reset / TLS / timeout, no HTTP status)
        //    → short backoff retry. These are the "error sending request
        //    for url …" / "connection reset" / "DNS lookup failed" class
        //    of errors that previously bubbled straight to the user.
        if (errorInfo.category === 'network') {
          const config = RETRY_CONFIGS.network;
          if (llmRetryCount < config.maxAttempts) {
            const delay = calculateRetryDelay(config, llmRetryCount);
            callbacks.onRetrying?.(llmRetryCount + 1, config.maxAttempts, delay, 'network');
            const ok = await this.sleepWithAbortCheck(delay);
            if (!ok) {
              this.abortController = null;
              callbacks.onAborted?.(iteration);
              return;
            }
            llmRetryCount++;
            iteration--;
            continue;
          }
          this.abortController = null;
          callbacks.onError(err);
          return;
        }

        // ── Non-retryable errors (auth, unknown) ──
        // Keep user message in history for potential resume
        this.abortController = null;
        callbacks.onError(err);
        return;
      }
    }

    // ── Max iterations reached ──
    // Give the model one last call to tell the user where things stand,
    // instead of ending on a canned line. Tools stay declared so the
    // history (which ends in tool results) stays valid for every
    // provider; any tool call it still makes is dropped, not run.
    this.todoState.interrupt();
    if (stopIfTargetChanged()) return;
    const summary = await this.summarizeAtStepLimit(
      sessionId, contextLines, makeProvider(providerConfig), useTools ? toolSpecs : [], callbacks, diagnosis, profile,
    );
    if (this.aborted) {
      this.abortController = null;
      callbacks.onAborted?.(iteration);
      return;
    }
    this.abortController = null;
    callbacks.onComplete(summary, undefined, true);
    } finally {
      // No teardown needed for the persistent todo listener — it is
      // owned by the UI and lives across runs.
      //
      // Drop the pending attachments list so a follow-up turn in the
      // same conversation doesn't re-inject stale "user attached:"
      // blocks into the system prompt. The on-disk files are kept
      // (the UI manages their lifecycle) so the agent can still
      // reference them by path if the user explicitly mentions them
      // again in a later turn.
      this.pendingAttachments = [];
    }
  }

  // ─── Step-limit summary ─────────────────────────────────────

  /**
   * One tool-less turn after the step limit: what was done, where it
   * stopped, what to do next. Falls back to a fixed notice when the call
   * fails or returns no text.
   */
  private async summarizeAtStepLimit(
    sessionId: string,
    contextLines: number,
    provider: AIProvider,
    toolSpecs: ToolSpec[],
    callbacks: AgentCallbacks,
    diagnosis = false,
    profile: ToolProfile = 'full',
  ): Promise<string> {
    const fallback = stepLimitNotice();
    if (this.aborted) return fallback;
    callbacks.onIterationStart?.();
    const meta = getSessionMeta(sessionId);
    const ctx = gatherContext(sessionId, contextLines, { targetPaneNumber: meta.targetPaneNumber, diagnosis: diagnosis || profile === 'explain' });
    const systemPrompt = buildSystemPrompt(ctx, toolSpecs.length > 0, {
      diagnosis, profile,
      memoryKey: meta.memoryKey,
      todoBlock: this.todoState.renderForSystemPrompt(),
      contextLines,
      stepLimitReached: true,
    });
    this.abortController = new AbortController();
    try {
      const response = await this.callLLM(
        provider,
        [
          { role: 'system', content: systemPrompt.text, stablePrefixChars: systemPrompt.stablePrefixChars },
          ...this.messages,
        ],
        toolSpecs.length > 0 ? toolSpecs : undefined,
        callbacks,
        this.abortController.signal,
      );
      this.runUsage = addUsage(this.runUsage, response.usage);
      const text = response.text.trim();
      if (!text) return fallback;
      this.messages.push({
        role: 'assistant',
        content: text,
        ...(response.reasoning ? { reasoning_content: response.reasoning } : {}),
      });
      return text;
    } catch {
      return fallback;
    }
  }

  // ─── LLM Call (Promise wrapper around streaming) ───────────

  private callLLM(
    provider: AIProvider,
    messages: ChatMessage[],
    tools: ToolSpec[] | undefined,
    callbacks: AgentCallbacks,
    signal: AbortSignal,
  ): Promise<{ text: string; toolCalls?: ToolCall[]; reasoning?: string; truncated?: boolean; anthropicContent?: unknown[]; usage?: TokenUsage }> {
    return abortableOperation(signal, (resolve, reject) => {
      let settled = false;

      const streamCallbacks: StreamCallbacks = {
        onToken: (token) => {
          if (!signal.aborted) callbacks.onToken(token);
        },
        onReasoning: (token) => {
          if (!signal.aborted) callbacks.onReasoning?.(token);
        },
        onToolCall: () => {
          // Individual tool-call notifications are handled after onComplete
        },
        onComplete: (fullText, toolCalls, reasoning, info) => {
          if (settled) return;
          settled = true;
          resolve({
            text: fullText,
            toolCalls: toolCalls ?? undefined,
            reasoning,
            truncated: info?.truncated,
            anthropicContent: info?.anthropicContent,
            usage: info?.usage,
          });
        },
        onError: (error) => {
          if (settled) return;
          settled = true;
          reject(error);
        },
      };

      provider.chat(messages, streamCallbacks, signal, tools);
    });
  }

  // ─── Pending Message Flush ──────────────────────────────

  /**
   * Move user-injected messages from the pending queue into the
   * conversation history. Called at the start of each iteration so
   * the LLM can perceive messages sent while the agent was working.
   */
  private flushPendingMessages(): void {
    if (this.pendingUserMessages.length === 0) return;
    const combined = this.pendingUserMessages.join('\n\n');
    this.pendingUserMessages = [];

    // If the last message is already a user message, merge to avoid
    // consecutive user messages (which break Anthropic). Handles both
    // string and multimodal ContentPart[] shapes.
    const last = this.messages[this.messages.length - 1];
    if (last && last.role === 'user') {
      if (typeof last.content === 'string') {
        last.content += `\n\n${combined}`;
      } else {
        last.content.push({ type: 'text', text: `\n\n${combined}` });
      }
    } else {
      this.messages.push({ role: 'user', content: combined });
    }
  }

  // ─── Sleep with Abort Check ────────────────────────────────

  /** Sleep for the given duration. Returns false if aborted during sleep. */
  private async sleepWithAbortCheck(ms: number): Promise<boolean> {
    const step = 500;
    let remaining = ms;
    while (remaining > 0 && !this.aborted) {
      await new Promise((r) => setTimeout(r, Math.min(step, remaining)));
      remaining -= step;
    }
    return !this.aborted;
  }
}

// ─── Legacy Alias ────────────────────────────────────────────────
// ai-capsule.ts imports `AIAgent` — keep backward-compatible export.
export { ToolAgent as AIAgent };
