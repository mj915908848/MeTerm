import { toolOutcome } from './ai-tool-outcome.ts';
import type { ConvEntry } from './ai-capsule-types';
import type { AgentCallbacks } from './ai-agent';

type Turn = Extract<ConvEntry, { type: 'user' }>;

// Injected follow-ups are user entries too. Only a top-level send opens a run.
export function interruptedRun(messages: readonly ConvEntry[]) {
  let turn: Turn | undefined;
  let count = 0;
  let unverified = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const entry = messages[i];
    if (entry.type === 'user' && entry.runStatus) {
      if (entry.runStatus !== 'active' && entry.runStatus !== 'paused') break;
      turn ??= entry;
      if (!entry.continuesTask) break;
    } else if (entry.type === 'tool_call' && entry.toolName !== 'todo_write') {
      count++;
      const { status, priorUnconfirmed } = toolOutcome(entry.toolName, entry.result, entry.args.command);
      if (priorUnconfirmed || (status !== 'no_match' && (entry.result == null || entry.isError || status !== 'success'))) {
        unverified++;
      }
    }
  }
  return turn && { turn, count, unverified };
}

// The active marker also survives a crash that prevented any terminal event.
// Persist calls before their results arrive, including during approval waits.
export function trackRun(turn: Turn, callbacks: AgentCallbacks, save: () => void): AgentCallbacks {
  return {
    ...callbacks,
    onToolCall(name, args) {
      callbacks.onToolCall?.(name, args);
      save();
    },
    onComplete(text, experience, paused) {
      turn.runStatus = paused ? 'paused' : 'done';
      callbacks.onComplete(text, experience, paused);
    },
    onError(error) {
      turn.runStatus = 'paused';
      callbacks.onError(error);
      save();
    },
    onAborted(steps) {
      turn.runStatus = 'paused';
      callbacks.onAborted?.(steps);
      save();
    },
  };
}

// Results drain in request order, including repeated calls to the same tool.
// Never fill a missing result from a previous interrupted run.
export function pendingTool(messages: readonly ConvEntry[], name: string) {
  let pending: Extract<ConvEntry, { type: 'tool_call' }> | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    const entry = messages[i];
    if (entry.type === 'user' && entry.runStatus) break;
    if (entry.type === 'tool_call' && entry.toolName === name && entry.result === null) pending = entry;
  }
  return pending;
}

// Normal sends discard unanswered prompts. A crash before the first model
// response leaves the actual task in precisely that position.
export function resumeContent(messages: import('./ai-provider').ChatMessage[], request: string) {
  const parts: import('./ai-provider').ContentPart[] = [];
  let first = messages.length;
  while (first > 0 && messages[first - 1].role === 'user') first--;
  for (const { content } of messages.splice(first)) {
    if (typeof content === 'string') parts.push({ type: 'text', text: content });
    else parts.push(...content);
  }
  if (!parts.length) return request;
  parts.push({ type: 'text', text: '\n\n' + request });
  return parts;
}
