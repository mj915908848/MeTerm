import type { ManagedTerminal } from './terminal-types';

export function readyForBatch(mt: ManagedTerminal | undefined): mt is ManagedTerminal {
  return !!mt && !mt.ended && !!(mt.transport?.connected || mt.ws?.readyState === 1)
    && mt.shellState.hookInjected && mt.shellState.phase === 'ready' && mt.shellState.promptOpen
    && mt.terminal.buffer.active.type === 'normal';
}

export function validBatchCommand(command: string): boolean {
  return !!command.trim() && command.length <= 2048
    && !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(command);
}

export type BatchState = 'ready' | 'blocked' | 'queued' | 'running' | 'success' | 'failed' | 'unknown';
export type BatchResult = { status: string; exitCode: number; output: string };
export interface BatchRow {
  state: BatchState;
  result?: BatchResult;
  ready(): boolean;
  execute(command: string, check: () => void): Promise<BatchResult>;
}

/** One approval per immutable command/target set. A timeout is never a retryable failure. */
export async function runBatch(
  selection: readonly BatchRow[], command: string, signal: AbortSignal,
  approve: () => Promise<boolean>, render: () => void,
): Promise<void> {
  const rows = [...new Set(selection)].filter(row => row.state === 'ready' || row.state === 'failed');
  if (!validBatchCommand(command) || !rows.length || signal.aborted || !await approve() || signal.aborted) return;
  for (const row of rows) {
    row.state = 'queued';
    row.result = undefined;
  }
  render();
  let next = 0;
  async function worker() {
    while (next < rows.length) {
      const row = rows[next++];
      let sent = false;
      const check = () => {
        if (signal.aborted || !row.ready()) throw new Error('Target unavailable');
        sent = true;
      };
      try {
        if (signal.aborted || !row.ready()) {
          row.state = 'blocked';
        } else {
          row.state = 'running';
          render();
          const result = await row.execute(command, check);
          row.result = result;
          row.state = result.status !== 'completed' || result.exitCode < 0 || !row.ready()
            ? 'unknown' : result.exitCode === 0 ? 'success' : 'failed';
        }
      } catch {
        row.state = sent ? 'unknown' : 'blocked';
      }
      render();
    }
  }
  await Promise.all(Array.from({ length: Math.min(rows.length, 4) }, worker));
}
