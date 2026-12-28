// Translate legacy tool text at the execution boundary. Only terminal tools
// own status headers. A file or log can itself contain a status line.
export type ToolStatus = 'no_match' | 'success' | 'failed' | 'timeout' | 'cancelled' | 'waiting' | 'unknown' | 'conflict';
export interface ToolOutcome {
  status: ToolStatus;
  exitCode?: number;
  priorUnconfirmed?: boolean;
}

// Only interpret a simple final grep. Never evaluate shell syntax or infer
// success for earlier commands from the last process's exit code.
function grepMiss(command: unknown, body: string): false | 'single' | 'mixed' {
  if (typeof command !== 'string') return false;
  const line = command.trim();
  // Replace complete literal arguments before looking for shell separators.
  // Reject unbalanced quotes, expansions, comments and multiline scripts.
  if (/[\r\n]/.test(line)) return false;
  const simple = line.replace(/'[^']*'|"[^"$`\\]*"/g, value => value[1] === '-' ? '-arg' : 'arg');
  if (/[#'"\\$`(){}]/.test(simple)) return false;
  const last = simple.slice(simple.lastIndexOf(';') + 1).trim();
  if (/[&!<>]|\|\|/.test(last)) return false;
  const query = last.slice(last.lastIndexOf('|') + 1).trim();
  const match = /^grep\s+(?:(-c|--count)\s+)?(?:--\s+)?(?!-)\S+(?:\s+(?!-)\S+)?$/.exec(query);
  if (!match) return false;
  if (/(?:^|[;|&])\s*false\b/.test(simple)) return false;
  const output = body.trim();
  const kind = simple === query ? 'single' : 'mixed';
  if (!match[1]) return !simple.includes(';') && (!output || output === '(no output captured)') && kind;
  if (!simple.includes(';')) return output === '0' && kind;
  // Mixed commands are ambiguous. Keep the error if an upstream diagnostic
  // is visible or all we have is a count with no preceding evidence.
  if (!/\n0$/.test(output)) return false;
  return !/(?:^|\s)(?:error|failed|failure|fatal|cannot|denied|not found|no such|invalid|timeout)\b|^\S+:\s|错误|失败|拒绝|不存在/im.test(output) && 'mixed';
}

const terminal = new Set(['run_command', 'watch_terminal', 'wait_for_user_input']);
export function toolOutcome(name: string, result: unknown, command?: unknown): ToolOutcome {
  const raw = typeof result === 'string' ? result : String((result as { text?: unknown } | null)?.text ?? '');
  const text = raw.replace(/^\[(?:pane: |Pane )\d+\]\n/, '');
  if (terminal.has(name) || !name) {
    const status = /^\[status: ([a-z_]+)(?:,|\])/.exec(text)?.[1];
    if (status === 'completed') {
      const code = /^\[status: completed, (?:elapsed: [^\]\n]+, )?exit: (-?\d+)\]/.exec(text)?.[1];
      if (code == null || Number(code) < 0) return { status: 'unknown' };
      const exitCode = Number(code);
      if (name === 'run_command' && exitCode === 1) {
        const miss = grepMiss(command, text.slice(text.indexOf(']') + 1));
        if (miss) return { status: 'no_match', exitCode, priorUnconfirmed: miss === 'mixed' };
      }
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
