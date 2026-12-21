import type { ManagedTerminal } from './terminal-types';

// xterm 5.5 pauses a hidden screen and defers refresh() to an animation frame.
// WKWebView may not deliver that frame until the next layout change.
type RenderService = {
  _isPaused?: boolean;
  _handleIntersectionChange?: (entry: { isIntersecting: boolean }) => void;
  _renderRows?: (start: number, end: number) => void;
};

export function resumeVisibleRenderer(mt: ManagedTerminal): RenderService | undefined {
  const service = (mt.terminal as unknown as {
    _core?: { _renderService?: RenderService };
  })._core?._renderService;
  if (service?._isPaused && mt.container.classList.contains('active') &&
      mt.container.isConnected && mt.container.clientWidth && mt.container.clientHeight) {
    service._handleIntersectionChange?.({ isIntersecting: true });
  }
  return service;
}

export function watchTerminalPaint(mt: ManagedTerminal) {
  let pending: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    if (pending !== undefined) clearTimeout(pending);
    pending = undefined;
  };
  const expectPaint = () => {
    if (pending !== undefined || mt.ended || !mt.container.classList.contains('active')) return;
    // Keep the first deadline even during continuous output. Normally onRender
    // cancels it within one frame. Never resize the shell to provoke a repaint.
    pending = setTimeout(() => {
      pending = undefined;
      if (mt.ended || !mt.container.isConnected || !mt.container.classList.contains('active')
        || !mt.container.clientWidth || !mt.container.clientHeight) return;
      try {
        const service = resumeVisibleRenderer(mt);
        const lastRow = mt.terminal.rows - 1;
        if (service?._renderRows && !service._isPaused) service._renderRows(0, lastRow);
        else mt.terminal.refresh(0, lastRow);
      } catch (error) {
        console.warn('Terminal paint recovery failed', error);
      }
    }, 100);
  };
  const parsed = mt.terminal.onWriteParsed(expectPaint);
  const rendered = mt.terminal.onRender(cancel);
  expectPaint();
  return {
    expectPaint, cancel,
    dispose() {
      cancel();
      parsed.dispose();
      rendered.dispose();
    },
  };
}

// CanvasAddon resets the text bitmap again in its device-pixel resize
// observer, after fit() has already painted. Attribute mutations are delivered
// before compositing, including when a settings change replaces the canvas.
export function watchCanvasSize(mt: ManagedTerminal) {
  const screen = mt.container.querySelector?.('.xterm-screen');
  if (!screen || typeof MutationObserver === 'undefined') return;
  const observer = new MutationObserver(records => {
    if (mt.ended || !mt.canvasAddon || !mt.container.classList.contains('active') ||
        !records.some(({ target }) => (target as Element).classList.contains('xterm-text-layer'))) return;
    try {
      const service = resumeVisibleRenderer(mt);
      if (!service?._isPaused) service?._renderRows?.(0, mt.terminal.rows - 1);
    } catch {
      // The addon can be disposed mid-switch. xterm still queues its own refresh.
    }
  });
  observer.observe(screen, { subtree: true, attributeFilter: ['width', 'height'] });
  return observer;
}
