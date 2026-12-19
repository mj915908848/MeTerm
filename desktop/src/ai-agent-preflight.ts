import { invoke } from '@tauri-apps/api/core';
import { localReadApprovalKey, resolveLocalToolPath, resolvePaneTarget } from './ai-tools-core';
import type { buildToolContext, ToolHandler } from './ai-tools';
import {
  decideTerminalSubmitPermission,
  decidePromptAnswerPermission,
  type PermissionDecision,
  type PermissionMode,
  type PermissionRule,
} from './ai-permission-rules';
import { classifyTerminalInput, type TerminalSubmit } from './ai-terminal-submit';
import { readShellInputState } from './ai-tools-command';

const SCOPED_READ_TOOLS = new Set(['read_file', 'grep_search', 'glob_search', 'list_directory']);
export const TERMINAL_INPUT_TOOLS = new Set(['type_text', 'press_keys']);
export const TERMINAL_WRITE_TOOLS = new Set(['run_command', 'type_text', 'press_keys']);

export function terminalSessionFor(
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
export function checkTerminalInput(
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
export function terminalConfirmArgs(args: Record<string, unknown>, submit: TerminalSubmit): Record<string, unknown> {
  if (submit.kind === 'none') return args;
  return { ...args, submittedCommands: submit.lines, submittedLineUnknown: submit.kind === 'unknown' };
}

type ReadScopePreflight =
  | { kind: 'safe'; canonicalPath: string }
  | { kind: 'confirmation-required'; canonicalPath?: string }
  | { kind: 'invalid'; reason: string };

export async function preflightReadScopeConfirmation(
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

export function rememberAuthorizedReadPath(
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
