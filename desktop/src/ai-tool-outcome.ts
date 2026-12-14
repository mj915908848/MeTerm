// Translate legacy tool text at the execution boundary. Only terminal tools
// own status headers. A file or log can itself contain a status line.
export type ToolStatus = 'success' | 'failed' | 'timeout' | 'cancelled' | 'waiting' | 'unknown' | 'conflict';
export interface ToolOutcome {
  status: ToolStatus;
  exitCode?: number;
}

const terminal = new Set(['run_command', 'watch_terminal', 'wait_for_user_input']);
export function toolOutcome(name: string, result: unknown): ToolOutcome {
  const raw = typeof result === 'string' ? result : String((result as { text?: unknown } | null)?.text ?? '');
  const text = raw.replace(/^\[(?:pane: |Pane )\d+\]\n/, '');
  if (terminal.has(name) || !name) {
    const status = /^\[status: ([a-z_]+)(?:,|\])/.exec(text)?.[1];
    if (status === 'completed') {
      const code = /^\[status: completed, (?:elapsed: [^\]\n]+, )?exit: (-?\d+)\]/.exec(text)?.[1];
      if (code == null || Number(code) < 0) return { status: 'unknown' };
      const exitCode = Number(code);
      return { status: exitCode === 0 ? 'success' : exitCode === 130 ? 'cancelled' : 'failed', exitCode };
    }
    if (status === 'timeout') return { status: 'timeout' };
    if (status === 'aborted' || status === 'cancelled') return { status: 'cancelled' };
    if (status?.startsWith('waiting_') || status === 'tui') return { status: 'waiting' };
    if (status) return { status: 'unknown' };
  }
  if (name === 'upload_file' || name === 'download_file') {
    if (text.startsWith('CONFLICT:')) return { status: 'conflict' };
    if (/cancelled by user/i.test(text)) return { status: 'cancelled' };
    if (/^(Upload|Download) failed:/.test(text)) return { status: 'failed' };
  }
  if (/^Error(?::|$| (?:reading|writing|editing|copying) file:| (?:listing directory|during (?:glob|grep) search)(?: \(SSH\))?:)/.test(text)
    || (name === 'read_screen' && text.startsWith('[read_screen: failed'))
    || (name === 'web_search' && /^Search (error:|request failed)/.test(text))
    || (name === 'write_file' && text.startsWith('Content too large'))
    || (name === 'read_file' && /^(File too large \(|This appears to be a binary file)/.test(text))) {
    return { status: 'failed' };
  }
  return { status: terminal.has(name) ? 'unknown' : 'success' };
}

export function modelToolText(result: string, isError: boolean): string {
  // Preserve structured terminal headers and avoid "Error: Error: ...".
  return isError && !/^(?:\[pane: \d+\]\n)?(?:\[status: |Error\b)/.test(result)
    ? 'Error: ' + result : result;
}
