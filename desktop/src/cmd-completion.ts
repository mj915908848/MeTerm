/**
 * cmd-completion.ts — Inline ghost text completion engine.
 * Renders gray suggestion text after the cursor, accepted via Right Arrow.
 */

import type { Terminal } from '@xterm/xterm';
import { canSuggest } from './cmd-completion-history.ts';
import type { CompletionIndex, CompletionCandidate } from './cmd-completion-data';

export class InlineCompletion {
  private subscribe: (listener: (data: string) => void) => () => void;
  private suggest?: (prefix: string) => string | null;
  private listeners: { dispose(): void }[] = [];
  private awaitingEcho = false;
  private accepting = false;
  private suspended = false;
  private terminal: Terminal;
  private container: HTMLDivElement;
  private index: CompletionIndex;

  private lineBuffer = '';
  private ghostEl: HTMLSpanElement | null = null;
  private currentSuggestion: string | null = null;
  private allMatches: CompletionCandidate[] = [];
  private matchIndex = 0;
  private unsubInput: (() => void) | null = null;
  private debounceTimer: number | null = null;

  constructor(
    terminal: Terminal, container: HTMLDivElement,
    subscribe: (listener: (data: string) => void) => () => void,
    index: CompletionIndex, suggest?: (prefix: string) => string | null,
  ) {
    this.subscribe = subscribe;
    this.suggest = suggest;
    this.terminal = terminal;
    this.container = container;
    this.index = index;
  }

  attach(): void {
    if (this.suggest) {
      this.listeners.push(
        this.terminal.onScroll(() => this.hideGhost()),
        this.terminal.onResize(() => this.hideGhost()),
        this.terminal.onWriteParsed(() => {
          if (this.awaitingEcho && this.atPrompt()) this.renderSuggestion();
          else if (this.isActive() && !this.atPrompt()) this.hideGhost();
        }),
      );
    }
    this.unsubInput = this.subscribe(data => {
      if (this.accepting) return;
      this.hideGhost();
      // Focus reports do not edit the command line.
      if (/^\x1b\[[IO]$/.test(data)) return;
      if (/[\r\n\x03\x15]/.test(data)) {
        this.resetBuffer();
        return;
      }
      // Navigation, readline edits and shell completion make the typed
      // prefix unreliable. Resume only on a new or cleared command line.
      if (this.suggest && (this.terminal.buffer.active.type === 'alternate'
          || /[\x00-\x07\x09-\x1f\x80-\x9f]/.test(data))) {
        this.suspended = true;
        this.lineBuffer = '';
      }
      if (this.suspended || /[\t\x1b]/.test(data)) return;
      let changed = false;
      for (const ch of data) {
        if (ch === '\x7f' || ch === '\b') {
          this.lineBuffer = Array.from(this.lineBuffer).slice(0, -1).join('');
          changed = true;
        } else if (ch.charCodeAt(0) >= 32) {
          this.lineBuffer += ch;
          changed = true;
        }
      }
      if (changed) this.debounceSuggest();
    });
  }

  detach(): void {
    if (this.unsubInput) {
      this.unsubInput();
      this.unsubInput = null;
    }
    for (const listener of this.listeners.splice(0)) listener.dispose();
    this.resetBuffer();
    this.ghostEl?.remove();
    this.ghostEl = null;
  }

  private atPrompt(): boolean {
    const buf = this.terminal.buffer.active;
    if (buf.type === 'alternate' || buf.viewportY !== buf.baseY || this.terminal.hasSelection()) return false;
    const line = buf.getLine(buf.baseY + buf.cursorY);
    if (!line || line.translateToString(true, buf.cursorX).length) return false;
    return canSuggest(this.lineBuffer, line.translateToString(false, 0, buf.cursorX));
  }

  handleKey(event: KeyboardEvent): boolean {
    if (event.type !== 'keydown' || event.isComposing || event.altKey || event.metaKey
        || event.shiftKey || event.ctrlKey || !this.isActive()) return false;
    if (event.key === 'ArrowRight') return this.handleRightArrow();
    if (event.key === 'Escape') {
      this.hideGhost();
      return !!this.suggest;
    }
    if (!this.suggest && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      return this.handleUpDown(event.key === 'ArrowUp' ? 'up' : 'down');
    }
    return false;
  }

  /** Right Arrow inserts only the visible suffix, never Enter. */
  handleRightArrow(): boolean {
    const command = this.currentSuggestion;
    if (!command || !this.atPrompt() || !command.startsWith(this.lineBuffer)
        || (this.suggest && this.suggest(this.lineBuffer) !== command)) {
      this.hideGhost();
      return false;
    }
    const suffix = command.slice(this.lineBuffer.length);
    this.hideGhost();
    if (!suffix) return false;
    // xterm echoes paste through onData synchronously, including bracket markers.
    this.accepting = true;
    try {
      this.terminal.paste(suffix);
      this.lineBuffer = command;
    } finally {
      this.accepting = false;
    }
    return true;
  }

  /** Up/Down arrow to cycle through candidates. Returns true if handled. */
  handleUpDown(direction: 'up' | 'down'): boolean {
    if (!this.isActive() || this.allMatches.length <= 1) return false;

    if (direction === 'down') {
      this.matchIndex = (this.matchIndex + 1) % this.allMatches.length;
    } else {
      this.matchIndex = (this.matchIndex - 1 + this.allMatches.length) % this.allMatches.length;
    }

    this.showGhost(this.allMatches[this.matchIndex].text);
    return true;
  }

  /** Whether ghost text is currently visible. */
  isActive(): boolean {
    return this.ghostEl !== null && this.ghostEl.style.display !== 'none';
  }

  hideGhost(): void {
    this.awaitingEcho = false;
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    this.debounceTimer = null;
    if (this.ghostEl) {
      this.ghostEl.style.display = 'none';
    }
    this.currentSuggestion = null;
    this.allMatches = [];
    this.matchIndex = 0;
  }

  /** Reset lineBuffer (e.g. when shell reports command executed). */
  resetBuffer(): void {
    this.suspended = false;
    this.lineBuffer = '';
    this.hideGhost();
  }

  private debounceSuggest(): void {
    this.debounceTimer = window.setTimeout(() => {
      this.debounceTimer = null;
      if (this.lineBuffer.trim().length < 2) return;
      if (this.suggest && !this.atPrompt()) {
        // A remote PTY may echo the prefix after the debounce window.
        this.awaitingEcho = true;
        return;
      }
      this.renderSuggestion();
    }, 50);
  }

  private renderSuggestion(): void {
    this.awaitingEcho = false;
    if (this.suggest) {
      const best = this.suggest(this.lineBuffer);
      if (best) this.showGhost(best);
      return;
    }
    this.allMatches = this.index.getMatches(this.lineBuffer, 10);
    if (this.allMatches.length) this.showGhost(this.allMatches[0].text);
  }

  private showGhost(suggestion: string): void {
    const prefix = this.lineBuffer;
    const suffix = suggestion.slice(prefix.length);
    if (!suffix) { this.hideGhost(); return; }

    if (!this.ghostEl) {
      this.ghostEl = document.createElement('span');
      this.ghostEl.className = 'cmd-ghost-text';
      this.container.appendChild(this.ghostEl);
    }

    // Position based on xterm cursor
    const buf = this.terminal.buffer.active;
    const screen = this.container.querySelector('.xterm-screen');
    if (!screen) { this.hideGhost(); return; }

    const screenRect = screen.getBoundingClientRect();
    const containerRect = this.container.getBoundingClientRect();

    // The old guard targeted a removed private xterm options field and
    // therefore rejected every suggestion before it could be rendered.
    // Font size is part of the public Terminal API; only use renderer internals
    // opportunistically for the exact cell size and fall back to the screen
    // geometry when the renderer implementation changes.
    const core = (this.terminal as any)._core;
    const rendererCell = core?._renderService?.dimensions?.css?.cell;
    const cellWidth = rendererCell?.width || screenRect.width / this.terminal.cols;
    const cellHeight = rendererCell?.height || screenRect.height / this.terminal.rows;
    if (!Number.isFinite(cellWidth) || cellWidth <= 0 ||
        !Number.isFinite(cellHeight) || cellHeight <= 0) {
      this.hideGhost();
      return;
    }

    this.ghostEl.style.left = `${buf.cursorX * cellWidth + screenRect.left - containerRect.left}px`;
    this.ghostEl.style.top = `${buf.cursorY * cellHeight + screenRect.top - containerRect.top}px`;
    this.ghostEl.style.height = `${cellHeight}px`;
    this.ghostEl.style.lineHeight = `${cellHeight}px`;
    this.ghostEl.style.fontSize = `${this.terminal.options.fontSize}px`;
    this.ghostEl.style.fontFamily = this.terminal.options.fontFamily ?? '';
    this.ghostEl.textContent = suffix;
    this.ghostEl.style.display = 'inline';

    // Avoid accepting unseen arguments past the right edge.
    if (this.suggest && this.ghostEl.offsetWidth > (this.terminal.cols - buf.cursorX) * cellWidth + 1) {
      this.hideGhost();
      return;
    }
    this.currentSuggestion = suggestion;
  }
}
