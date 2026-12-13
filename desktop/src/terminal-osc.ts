import { encodeMessage, MsgFileList, MsgInput } from './protocol';
import { sanitizeNotificationText } from './terminal-patches';
import { prefetchDirCache } from './terminal-file-link';
import { DrawerManager } from './drawer';
import { sendToTerminal } from './terminal-transport';
import { readText as clipboardReadText, writeText as clipboardWriteText } from '@tauri-apps/plugin-clipboard-manager';
import type { ManagedTerminal } from './terminal-types';
import { recordPrompt, trackPromptEnd } from './terminal-command-block';

export interface OscHandlerCallbacks {
  /** Called when shell state transitions to idle (OSC 7768) */
  onShellIdle: (sessionId: string) => void;
  /** Called when hook reports its shell type via OSC 7766 meterm_init */
  onShellTypeDetected?: (sessionId: string, shellType: string) => void;
}

/**
 * Handle OSC events received from the Rust backend via MSG_OSC_EVENT.
 *
 * The Rust OscFilter intercepts OSC 7/7766/7768/9/777 sequences from terminal
 * output and sends them as structured JSON events over WebSocket. This function
 * processes those events — updating shell state, triggering callbacks, etc.
 *
 * OSC 10/11 (color queries) are NOT intercepted by Rust and continue to be
 * handled directly by xterm.js in terminal-settings.ts.
 */
export function handleOscEvents(
  mt: ManagedTerminal,
  payload: Uint8Array,
  callbacks: OscHandlerCallbacks,
  options: { includePrefetch?: boolean } = {},
): void {
  const { includePrefetch = true } = options;
  let events: OscEventPayload[];
  try {
    events = JSON.parse(new TextDecoder().decode(payload));
    if (!Array.isArray(events)) events = [events];
  } catch {
    return;
  }

  for (const ev of events) {
    switch (ev.t) {
      case 'cwd': {
        const cwd = ev.cwd;
        if (cwd && cwd !== mt.shellState.cwd) {
          // With the hook in place, the tokened OSC 7768 owns `shellState.cwd`
          // (the agent's working directory). OSC 7 has no token, so any program
          // output could forge it; it still drives the file drawer listing.
          if (!mt.shellState.hookInjected) mt.shellState.cwd = cwd;
          if (DrawerManager.getServerInfo(mt.id)) {
            // SSH session: request remote directory listing via SFTP
            try {
              const req = JSON.stringify({ path: cwd });
              sendToTerminal(mt, encodeMessage(MsgFileList, new TextEncoder().encode(req)));
            } catch { /* ignore */ }
          } else {
            // Local session: prefetch local directory cache
            prefetchDirCache(cwd);
          }
        }
        break;
      }
      case 'marker': {
        const { id, data } = ev;
        if (id === 'meterm_init') {
          const shellTypes = ['bash', 'zsh', 'fish', 'powershell'] as const;
          const code = parseInt(data, 10);
          if (!isNaN(code) && code >= 0 && code < shellTypes.length) {
            callbacks.onShellTypeDetected?.(mt.id, shellTypes[code]);
          }
          // Not proof of a hook on its own: OSC 7766 carries no token, so any
          // output (`cat` of a log) can print it. Every hook sends its tokened
          // 7768 right after, and that is what marks the session hooked.
        } else {
          const resolver = mt._oscMarkerResolvers.get(id);
          if (resolver) {
            mt._oscMarkerResolvers.delete(id);
            resolver(parseInt(data, 10) || 0);
          }
        }
        break;
      }
      case 'shell': {
        // The hook reports an empty command when nothing new ran (empty Enter,
        // Ctrl-C) and for space-prefixed lines, which is how the agent sends its
        // own commands: those are named from what the agent sent, and kept out
        // of the user's command history.
        const byAgent = mt.shellState.phase === 'agent_executing';
        const cmd = ev.cmd ?? '';
        mt.commandTracker?.prompt(byAgent ? '' : cmd, ev.exit, ev.duration_ms);
        mt.shellState.lastExitCode = ev.exit ?? 0;
        mt.shellState.cwd = ev.cwd ?? '';
        mt.shellState.lastCommand = byAgent ? '' : cmd;
        recordPrompt(mt, cmd || (byAgent ? mt.shellState.agentCommand : ''), ev.exit ?? 0, byAgent);
        mt.shellState.agentCommand = '';
        mt.shellState.phase = 'ready';
        mt.shellState.hookInjected = true;
        // The hook reports before the shell prints its prompt, so the cursor is
        // not where input begins yet: follow it until the user types.
        mt.shellState.promptOpen = true;
        mt.terminal.write('', () => trackPromptEnd(mt));
        // Only prefetch local directories — SSH sessions use SFTP via 'cwd' handler
        if (includePrefetch && ev.cwd && !DrawerManager.getServerInfo(mt.id)) {
          prefetchDirCache(ev.cwd);
        }
        callbacks.onShellIdle(mt.id);
        break;
      }
      case 'progress': {
        const state = ev.state ?? 0;
        const percent = ev.percent ?? 0;
        if (state < 0 || state > 3) break;
        document.dispatchEvent(new CustomEvent('osc-progress', {
          detail: { sessionId: mt.id, state, percent: state === 0 ? 0 : percent },
        }));
        break;
      }
      case 'notify': {
        const title = sanitizeNotificationText(ev.title || 'Terminal');
        const body = sanitizeNotificationText(ev.body || '');
        if (!body) break;
        document.dispatchEvent(new CustomEvent('osc-notify', {
          detail: { sessionId: mt.id, title, body },
        }));
        break;
      }
      case 'clip_set': {
        // OSC 52 set: decode base64 (UTF-8 bytes) and write to system clipboard
        try {
          const binary = atob(ev.data);
          const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
          const text = new TextDecoder().decode(bytes);
          void clipboardWriteText(text);
        } catch { /* invalid base64 — ignore */ }
        break;
      }
      case 'clip_get': {
        // OSC 52 query: read system clipboard and send back as OSC 52 response
        void clipboardReadText().then((text) => {
          if (!text) return;
          const bytes = new TextEncoder().encode(text);
          // 分块转换避免 String.fromCharCode(...) 超过调用栈参数限制
          const CHUNK = 8192;
          let binary = '';
          for (let i = 0; i < bytes.length; i += CHUNK) {
            binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
          }
          const b64 = btoa(binary);
          const sel = ev.sel || 'c';
          const response = `\x1b]52;${sel};${b64}\x07`;
          sendToTerminal(mt, encodeMessage(MsgInput, new TextEncoder().encode(response)));
        }).catch(() => { /* clipboard read failed — ignore */ });
        break;
      }
    }
  }
}

// --- Legacy xterm.js OSC handler registration (kept for OSC 7766 marker resolvers) ---
// OSC 7/7768/9/777 are now handled by Rust OscFilter + handleOscEvents above.
// OSC 7766 marker resolvers still need xterm.js registration because the AI agent
// sends commands and waits for marker responses — but since Rust now intercepts 7766,
// the resolver is triggered by handleOscEvents, not xterm.js.
// So we keep registerOscHandlers as a no-op (callers still import it for type compat).

/**
 * @deprecated OSC handlers are now processed via Rust MSG_OSC_EVENT.
 * This function is kept for backward compatibility but registers nothing.
 */
export function registerOscHandlers(
  _mt: ManagedTerminal,
  _terminal: import('@xterm/xterm').Terminal,
  _callbacks: OscHandlerCallbacks,
  _options?: { includeOsc7?: boolean; includePrefetch?: boolean },
): void {
  // No-op: OSC 7/7766/7768/9/777 are intercepted by Rust OscFilter.
  // OSC 10/11 are registered in terminal-settings.ts (unchanged).
}

/** Payload types matching Rust OscEvent serde output */
interface OscCwd { t: 'cwd'; cwd: string }
interface OscMarker { t: 'marker'; id: string; data: string }
interface OscShellState { t: 'shell'; exit: number; cwd: string; cmd: string; duration_ms?: number | null }
interface OscProgress { t: 'progress'; state: number; percent: number }
interface OscNotify { t: 'notify'; title: string; body: string }
interface OscClipboardSet { t: 'clip_set'; sel: string; data: string }
interface OscClipboardGet { t: 'clip_get'; sel: string }
type OscEventPayload = OscCwd | OscMarker | OscShellState | OscProgress | OscNotify | OscClipboardSet | OscClipboardGet;
