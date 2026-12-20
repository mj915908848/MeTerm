/**
 * Detect xterm.js auto-responses to terminal queries (DA, DECRQM, DSR,
 * window ops, OSC color reports, etc.).  These must NOT be sent back to
 * the PTY — if they reach the shell while it's at an idle prompt the
 * escape prefix gets consumed by zle and the payload appears as visible
 * garbage text (e.g. "1016,2$y", "10;rgb:d4d4/…", "570;1043t").
 */
export function isTerminalAutoResponse(data: string): boolean {
  const c = data.charCodeAt(0);
  if (c !== 0x1b) return false;               // must start with ESC
  const c1 = data.charCodeAt(1);
  if (c1 === 0x5b) {                           // ESC [ — CSI sequence
    // DA1  : \x1b[?<digits;…>c
    // DA2  : \x1b[><digits;…>c
    // DSR  : \x1b[<digits;…>R   (cursor position report)
    // DECRQM: \x1b[?<digits;…>$y
    // Window ops: \x1b[<digits;…>t
    // DSR status: \x1b[<digits>n
    const tail = data.charAt(data.length - 1);
    if (tail === 'c' || tail === 'R' || tail === 't' || tail === 'n') return true;
    if (data.endsWith('$y')) return true;
    return false;
  }
  if (c1 === 0x5d) {                           // ESC ] — OSC sequence
    // OSC color reports: \x1b]<N>;rgb:…\x07  or  \x1b]<N>;rgb:…\x1b\\
    if (data.charCodeAt(data.length - 1) === 0x07) return true;
    if (data.endsWith('\x1b\\')) return true;
    return false;
  }
  return false;
}

/**
 * Build an escape sequence string that re-enables the given mouse tracking
 * protocol and encoding.  Returns empty string if no mouse mode was active.
 *
 * Protocol names match xterm.js CoreMouseService._activeProtocol.
 * Encoding names match xterm.js CoreMouseService._activeEncoding.
 */
export function buildMouseModeRestoreSeq(protocol: string, encoding: string): string {
  let seq = '';

  // Mouse tracking protocol
  switch (protocol) {
    case 'X10':   seq += '\x1b[?9h';    break; // X10 mouse reporting
    case 'VT200': seq += '\x1b[?1000h'; break; // Normal tracking mode
    case 'DRAG':  seq += '\x1b[?1002h'; break; // Button-event tracking
    case 'ANY':   seq += '\x1b[?1003h'; break; // Any-event tracking
    default:      return '';                    // NONE — nothing to restore
  }

  // Mouse encoding extension
  switch (encoding) {
    case 'SGR':        seq += '\x1b[?1006h'; break;
    case 'SGR_PIXELS': seq += '\x1b[?1016h'; break;
    // 'DEFAULT' uses X10-compatible encoding, no extra sequence needed
  }

  return seq;
}
