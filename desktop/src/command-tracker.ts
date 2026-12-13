// Per terminal, separate from the Agent's shell phase. Never retain typed input
// (it may be a password). Only the shell hook can supply a command name.
export interface CommandResult {
  command: string;
  exitCode: number;
  cwd?: string;
  durationMs?: number;
}

export class CommandTracker {
  private pending?: { start: number; cwd: string };
  latest?: CommandResult;

  submit(cwd: string, now = performance.now()): void {
    // Enter inside a foreground program must not restart the clock.
    this.pending ??= { start: now, cwd };
  }

  get running(): boolean { return !!this.pending; }

  prompt(command: string, exitCode: number, hookMs?: number | null, now = performance.now()): CommandResult | undefined {
    const pending = this.pending;
    this.pending = undefined;
    this.latest = undefined;
    // Empty prompts include private commands and Agent turns.
    if (!command.trim() || /^\s/.test(command) || !Number.isInteger(exitCode)) return;
    this.latest = {
      command: command.trim(),
      exitCode,
      cwd: pending?.cwd || undefined,
      // A zero from hooks without a pre-exec timer also means "unknown".
      durationMs: hookMs && Number.isSafeInteger(hookMs) && hookMs > 0
        ? hookMs : pending && Math.max(0, Math.round(now - pending.start)),
    };
    return this.latest;
  }
}

export function resultLabel(result: { exitCode?: number; durationMs?: number }): string {
  if (result.exitCode == null) return '';
  const status = result.exitCode === 0 ? '✓' : '✗ ' + result.exitCode;
  const ms = result.durationMs;
  if (ms == null) return status;
  return status + ' · ' + (ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1) + ' s');
}

export function matchesStatus(exitCode: number | undefined, status: string): boolean {
  if (status === 'success') return exitCode === 0;
  if (status === 'failure') return exitCode != null && exitCode !== 0;
  return true;
}
