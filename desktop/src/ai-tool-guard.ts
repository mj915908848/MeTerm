import type { RunStats } from './ai-run-stats';
import type { ToolContext, ToolHandler } from './ai-tools-core';
import { executeTool, type Outcome } from './ai-tool-execution.ts';
import { commandLooksMutating } from './ai-self-check.ts';

const writes = new Set(['edit_file', 'write_file', 'upload_file', 'download_file', 'save_host_note']);
const shareable = new Set(['read_file', 'read_output', 'list_directory', 'grep_search', 'glob_search', 'read_terminal']);
const interactive = new Set(['type_text', 'press_keys']);

function identity(name: string, args: Record<string, unknown>, session: string, cwd: string) {
  // The resolved session already accounts for the default and explicit pane.
  const keys = Object.keys(args).sort().filter(key => key !== 'pane' && key !== 'timeout');
  return JSON.stringify([session, cwd, name, keys.map(key => [key, args[key]])]);
}

/** Scoped to one user run. Share only in-flight reads after permission checks.
 * Never cache completed results across writes, user input or later turns. */
export class ToolRunGuard {
  private stats?: RunStats;
  constructor(stats?: RunStats) { this.stats = stats; }

  private reads = new Map<string, Promise<Outcome>>();
  private recent: { key: string; session: string; cwd: string; failed: boolean; mutation: boolean; round: number; path?: unknown; checkedAt?: number }[] = [];

  async execute(handler: ToolHandler, args: Record<string, unknown>, ctx: ToolContext, session: string, round: number): Promise<Outcome> {
    const name = handler.definition.name;
    const cwd = ctx.cwd ?? '';
    const key = identity(name, args, session, cwd);
    const same = this.recent.filter(entry => entry.key === key &&
      (entry.checkedAt == null || entry.checkedAt >= round));
    const mutation = writes.has(name) || (name === 'run_command' &&
      (handler.requiresConfirm(args) || commandLooksMutating(String(args.command))));
    const repeat = mutation && same.some(entry => entry.mutation)
      || interactive.has(name) && same.length >= 2
      || same.filter(entry => entry.failed).length >= 2;
    if (repeat) {
      this.stats?.tool(name, 'blocked', 0);
      return {
        status: 'failed', isError: true,
        result: 'Repeated action blocked before execution. Check the target with a fresh read, inspect the previous result and change your approach. Do not retry blindly.',
      };
    }
    const share = handler.isConcurrencySafe && shareable.has(name) && !args.sudo;
    if (share) {
      const pending = this.reads.get(key);
      if (pending) return pending;
    }
    const started = performance.now();
    const work = executeTool(handler, args, ctx);
    if (share) this.reads.set(key, work);
    try {
      const out = await work;
      this.stats?.tool(name, out.status, performance.now() - started);
      // A read ordered in the very same model response cannot have informed
      // a retry. Wait for a later response before allowing the same mutation.
      if (out.status === 'success') {
        const liveCheck = name === 'read_terminal' || name === 'read_screen' || (name === 'run_command' && !mutation);
        for (const entry of this.recent) {
          if (entry.session !== session || entry.round >= round || entry.checkedAt != null) continue;
          const relevant = entry.path != null ? name === 'read_file' && args.path === entry.path && cwd === entry.cwd : liveCheck;
          if (relevant) entry.checkedAt = round;
        }
      }
      const path = name === 'write_file' || name === 'edit_file' ? args.path : undefined;
      // Successful reads can verify a write, but a large unrelated read
      // batch must not evict it from the bounded repeat guard.
      if (mutation || interactive.has(name) || out.isError) {
        this.recent.push({ key, session, cwd, failed: out.isError, mutation, round, path });
        if (this.recent.length > 12) this.recent.shift();
      }
      return out;
    } finally {
      if (share) this.reads.delete(key);
    }
  }
}
