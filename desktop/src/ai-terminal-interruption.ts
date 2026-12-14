import { toolOutcome } from './ai-tool-outcome.ts';
/** Shell exit 130 means SIGINT, not successful command completion. */
export function isTerminalInterruption(tool: string, result: string): boolean {
  return (tool === 'run_command' || tool === 'watch_terminal') &&
    toolOutcome(tool, result).exitCode === 130;
}
