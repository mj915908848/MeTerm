// ─── AI Agent: Event Types & Async Queue ──────────────────
// Typed union of events emitted by the agent's AsyncGenerator
// main loop, plus a small queue helper that lets callback-style
// producers drive a pull-based async iterator.
//
// The existing `ToolAgent.send()` (callback-based) stays in place
// as a compatibility path.  New callers can use `ToolAgent.run()`
// which yields these events — enabling structured consumption,
// easier cancellation (AbortSignal cleanup), and a smoother path
// toward Claude-Code-style streaming UI.

import type { ToolCall } from './ai-provider';

import type { ExperienceDraft } from './ai-experience';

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

// ─── AgentEvent Union ───────────────────────────────────────

export type AgentEvent =
  /** A new agentic iteration is starting (iteration >= 1). */
  | { type: 'iteration_start'; iteration: number }
  /** Streaming text token from LLM. */
  | { type: 'stream_token'; token: string }
  /** Reasoning/thinking token (for models that emit thought tokens). */
  | { type: 'reasoning_token'; token: string }
  /** A thinking segment has ended — LLM emitted text before tool calls. */
  | { type: 'thinking_complete'; text: string }
  /** A tool is about to be executed. */
  | { type: 'tool_call_start'; toolName: string; args: Record<string, unknown>; callId: string }
  /** Tool execution finished. */
  | {
      type: 'tool_call_result';
      toolName: string;
      callId: string;
      result: string;
      isError: boolean;
    }
  /** Tool returned image attachments (e.g. read_screen). Fires AFTER tool_call_result. */
  | {
      type: 'tool_call_images';
      toolName: string;
      images: Array<{
        mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
        data: string;
        label?: string;
      }>;
    }
  /**
   * The agent needs user confirmation to run a tool.
   * The consumer MUST call `resolve(decision)` exactly once:
   *   - true   → approve
   *   - false  → reject
   *   - string → approve with edited command
   * Until resolved, the agent is paused.
   */
  | {
      type: 'tool_confirm_required';
      toolName: string;
      args: Record<string, unknown>;
      resolve: (decision: boolean | string) => void;
    }
  /** The agent finalized an assistant message (no more tool calls this turn). */
  | { type: 'assistant_message'; content: string }
  /** The entire run has completed successfully. */
  | { type: 'complete'; text: string; paused?: boolean; experience?: import('./ai-experience').ExperienceDraft }
  /** The run was aborted (user / abort signal). */
  | { type: 'aborted'; stepsCompleted: number }
  /** Tools were disabled because the model doesn't support them. */
  | { type: 'degraded'; reason: string }
  /** A transient error is being retried with backoff. */
  | { type: 'retrying'; attempt: number; maxAttempts: number; delayMs: number; reason: string }
  /**
   * The context window was compressed to fit within model limits.
   * Carries both sides of the message count so the UI can tell the user
   * how much history was folded away, and why it happened.
   *   - 'auto'     → proactive compression before the next call
   *   - 'overflow' → the provider rejected the request as too long
   */
  | {
      type: 'context_compressed';
      reason: 'auto' | 'overflow';
      beforeMessageCount: number;
      afterMessageCount: number;
    }
  /** Unrecoverable error — the run will stop after this event. */
  | { type: 'error'; error: Error };

// Silence unused-import warning — ToolCall is used by consumers importing
// from this module. Keep the import so future callId/ToolCall references
// stay in this file's re-export surface.
export type _ExportedForDocs = ToolCall;

// ─── AsyncEventQueue ────────────────────────────────────────
// Producer pushes events synchronously, consumer pulls them via
// async iteration. Supports graceful close + abort-by-error.

export class AsyncEventQueue<T> implements AsyncIterable<T> {
  private buffer: T[] = [];
  private resolvers: Array<(result: IteratorResult<T>) => void> = [];
  private closed = false;
  private error: Error | null = null;

  /** Enqueue an item. No-op if already closed. */
  push(item: T): void {
    if (this.closed) return;
    const resolver = this.resolvers.shift();
    if (resolver) {
      resolver({ value: item, done: false });
    } else {
      this.buffer.push(item);
    }
  }

  /** Mark the queue as finished. Pending pulls will receive { done: true }. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    while (this.resolvers.length > 0) {
      const r = this.resolvers.shift()!;
      r({ value: undefined as unknown as T, done: true });
    }
  }

  /** Fail the queue with an error — pending + future pulls throw. */
  fail(err: Error): void {
    if (this.closed) return;
    this.error = err;
    this.closed = true;
    while (this.resolvers.length > 0) {
      const r = this.resolvers.shift()!;
      // Signal error via throwing on next call; here we just resolve done.
      r({ value: undefined as unknown as T, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        if (this.error) return Promise.reject(this.error);
        if (this.buffer.length > 0) {
          return Promise.resolve({ value: this.buffer.shift()!, done: false });
        }
        if (this.closed) {
          return Promise.resolve({ value: undefined as unknown as T, done: true });
        }
        return new Promise((resolve) => this.resolvers.push(resolve));
      },
      return: (): Promise<IteratorResult<T>> => {
        this.close();
        return Promise.resolve({ value: undefined as unknown as T, done: true });
      },
    };
  }
}
