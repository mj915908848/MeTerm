import { t } from './i18n';
import { Terminal } from '@xterm/xterm';
import { CanvasAddon } from '@xterm/addon-canvas';
import { FitAddon } from '@xterm/addon-fit';
import { ImageAddon } from '@xterm/addon-image';
import { LigaturesAddon } from '@xterm/addon-ligatures';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { openUrl } from '@tauri-apps/plugin-opener';
import { type AppSettings, getTheme, getColorSchemeBg } from './themes';
import { getFontFamily, getEffectiveFontWeight } from './fonts';
import { isWindowsPlatform } from './app-state';
import type { ManagedTerminal } from './terminal-types';
import { terminalBehaviorOptions } from './terminal-settings';
import { createThumbnailTerminal } from './terminal-thumbnail';
import { patchCanvasBgOpacity, patchCanvasSharpness, patchOverlayScrollbar } from './terminal-patches';

interface SessionOptions {
  sessionId: string;
  index: number;
  onStatus: ManagedTerminal['onStatus'];
  onTitleChange: ManagedTerminal['onTitleChange'];
  source: { kind: 'new'; port: number; token: string } | { kind: 'transfer'; clientId: string | null };
}

/** Allocate without opening xterm. A transferred pane may not be mounted yet. */
export function createTerminalView(settings: AppSettings | null, options: SessionOptions): ManagedTerminal {
  const { sessionId, onStatus, onTitleChange, source } = options;
  const title = `${t('responseSession')} ${options.index}`;
  const transferred = source.kind === 'transfer';
  const clientId = transferred ? source.clientId : null;
  const port = transferred ? 0 : source.port;
  const token = transferred ? '' : source.token;
  const container = document.createElement('div');
  container.className = 'terminal-container';

  const thumbnailContainer = document.createElement('div');
  thumbnailContainer.className = 'terminal-thumbnail-source';
  document.body.appendChild(thumbnailContainer);

  const theme = settings ? getTheme(settings.theme) : undefined;
  const fontSize = settings?.fontSize || 14;
  const rawWeight = settings?.fontWeight || 400;
  const fontFamily = settings
    ? getFontFamily(settings.fontFamily, settings.enableNerdFont, rawWeight, settings.cjkFontFamily)
    : 'Menlo, Monaco, "Courier New", monospace';
  const fontWeight = settings
    ? getEffectiveFontWeight(settings.fontFamily, rawWeight)
    : 400;
  const opacityVal = settings ? Math.max(20, Math.min(100, settings.opacity)) / 100 : 1;
  const hasBackgroundImage = !!settings?.backgroundImage;
  const needsTransparency = isWindowsPlatform || opacityVal < 1 || hasBackgroundImage;

  const terminalTheme = (() => {
    if (!theme) return undefined;
    const bgHex = settings ? getColorSchemeBg(settings.colorScheme) : theme.background!;
    const bg = hasBackgroundImage || opacityVal < 1 ? 'rgba(0,0,0,0)' : bgHex;
    return { ...theme, background: bg };
  })();

  const terminal = new Terminal({
    ...terminalBehaviorOptions(settings),
    fontSize,
    fontFamily,
    fontWeight,
    fontWeightBold: 'bold',
    theme: terminalTheme,
    allowTransparency: needsTransparency,
    // Search highlights are decorations, which xterm still marks as proposed API.
    allowProposedApi: true,
  });
  const fitAddon = new FitAddon();
  terminal.loadAddon(fitAddon);
  let canvasAddon: CanvasAddon | null = null;
  if (needsTransparency) {
    try {
      canvasAddon = new CanvasAddon();
      terminal.loadAddon(canvasAddon);
    } catch {
      canvasAddon = null;
    }
  }
  // Unicode 11 wide character support — improves CJK character alignment
  try {
    const unicode11 = new Unicode11Addon();
    terminal.loadAddon(unicode11);
    terminal.unicode.activeVersion = '11';
  } catch { /* ignore */ }
  const thumbnailTerminal = createThumbnailTerminal(settings, thumbnailContainer, {
    fontSize, fontFamily, fontWeight, terminalTheme,
  });

  let hookInjected = false;
  return {
    id: sessionId,
    title,
    shellTitle: title,
    hasOscTitle: false,
    terminal,
    thumbnailTerminal,
    fitAddon,
    canvasAddon,
    webglAddon: null,
    ligaturesAddon: null,
    container,
    thumbnailContainer,
    ws: null,
    transport: null,
    clientId,
    viewReady: false,
    ended: false,
    reconnectAttempt: 0,
    reconnectTimer: null,
    _port: port,
    _token: token,
    resizeDebounce: null,
    settleTimers: [],
    lastSentCols: 0,
    lastSentRows: 0,
    observer: null,
    onStatus,
    onTitleChange,
    _transferGrace: transferred,
    _oscMarkerResolvers: new Map(),
    shellState: {
      phase: 'unknown', lastExitCode: 0, cwd: '', lastUserInputAt: 0,
      lastCommand: '', agentCommand: '', promptRow: -1, promptCol: 0, promptOpen: false,
      // Injection markers, OSC prompts and hook loss all write this flag.
      get hookInjected() { return hookInjected; },
      set hookInjected(active: boolean) {
        if (active === hookInjected) return;
        hookInjected = active;
        document.dispatchEvent(new CustomEvent('meterm-shell-hook-changed', { detail: { sessionId } }));
      },
    },
  };
}

export function openTerminalView(mt: ManagedTerminal, settings: AppSettings | null): void {
  const { terminal, container } = mt;
  if (settings?.enableLigatures) {
    try {
      const addon = new LigaturesAddon();
      terminal.loadAddon(addon);
      mt.ligaturesAddon = addon;
    } catch { /* Optional renderer enhancement. */ }
  }
  terminal.open(container);
  const opacityVal = settings ? Math.max(20, Math.min(100, settings.opacity)) / 100 : 1;
  const hasBackgroundImage = !!settings?.backgroundImage;
  // OSC 8 hyperlink support — makes URLs in terminal output clickable
  try { terminal.loadAddon(new WebLinksAddon((_e, uri) => { void openUrl(uri); })); } catch { /* ignore */ }
  // Sixel / iTerm2 inline image support
  try { terminal.loadAddon(new ImageAddon()); } catch { /* ignore */ }
  if (hasBackgroundImage) {
    container.style.backgroundColor = 'transparent';
  }
  // Apply opacity to explicit TUI backgrounds so they become semi-transparent
  // (like iTerm2's window-level transparency). xterm.js Canvas addon draws
  // explicit backgrounds via fillRect; text is drawn via drawImage (unaffected).
  patchCanvasBgOpacity(container, opacityVal);
  patchCanvasSharpness(container, !!settings?.fontSharpness);
  patchOverlayScrollbar(terminal, container);
  stabilizeViewport(mt);
  mt.viewReady = true;
}

function stabilizeViewport(mt: ManagedTerminal): void {
  const { terminal, container } = mt;
  // Viewport scroll stabilization.
  //
  // xterm.js's _refresh() transiently sets scrollArea.style.height to
  // smaller values during buffer reflow (e.g. Ink cursor-up + rewrite).
  // This causes the BROWSER to natively clamp scrollTop (bypassing any
  // JS-level interception). When the height recovers, scrollTop stays
  // at the clamped value — the viewport jumps to the top.
  //
  // Fix: block transient shrinks during buffer reflow but allow
  // legitimate shrinks after data stabilizes.  When a shrink is blocked,
  // a 150 ms decay timer starts.  If the height recovers before the
  // timer fires it was a transient reflow and the block was correct.
  // If the timer fires without recovery the floor is lowered to the
  // pending height — eliminating stale blank space below the prompt.
  const viewportEl = container.querySelector('.xterm-viewport') as HTMLElement | null;
  if (viewportEl) {
    const scrollAreaEl = viewportEl.querySelector('.xterm-scroll-area') as HTMLElement | null;
    if (scrollAreaEl) {
      let _heightFloor = 0;
      let _userScrolledUp = false;
      let _floorDecayTimer: ReturnType<typeof setTimeout> | null = null;
      let _pendingHeight = 0;

      viewportEl.addEventListener('wheel', (e) => {
        if (e.deltaY < 0) _userScrolledUp = true;
      }, { passive: true, capture: true });

      viewportEl.addEventListener('scroll', () => {
        const maxScroll = viewportEl.scrollHeight - viewportEl.clientHeight;
        if (maxScroll <= 0 || viewportEl.scrollTop >= maxScroll - 1) {
          _userScrolledUp = false;
        }
      }, { passive: true });

      // Intercept style.height on the scroll area element.
      const styleProto = Object.getPrototypeOf(scrollAreaEl.style);
      const heightDesc = Object.getOwnPropertyDescriptor(styleProto, 'height')
        || Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'height');
      if (heightDesc?.set && heightDesc?.get) {
        const origGet = heightDesc.get;
        const origSet = heightDesc.set;
        Object.defineProperty(scrollAreaEl.style, 'height', {
          get() { return origGet.call(this); },
          set(v: string) {
            const num = parseFloat(v);
            if (!isNaN(num)) {
              if (num >= _heightFloor) {
                // Height increasing or equal — update floor.
                // Cancel any pending decay since height recovered.
                _heightFloor = num;
                _pendingHeight = 0;
                if (_floorDecayTimer) {
                  clearTimeout(_floorDecayTimer);
                  _floorDecayTimer = null;
                }
              } else if (!_userScrolledUp) {
                // Height shrinking while viewport at bottom — block it
                // to prevent browser scrollTop clamping during reflow.
                // Schedule a decay: if height doesn't recover within
                // 150 ms this is a legitimate shrink, not a transient
                // reflow, so lower the floor.
                _pendingHeight = num;
                if (!_floorDecayTimer) {
                  _floorDecayTimer = setTimeout(() => {
                    _floorDecayTimer = null;
                    _heightFloor = _pendingHeight;
                    origSet.call(scrollAreaEl.style, _pendingHeight + 'px');
                  }, 150);
                }
                origSet.call(this, _heightFloor + 'px');
                return;
              }
              // If user scrolled up, allow shrinking (don't interfere)
            }
            origSet.call(this, v);
          },
          configurable: true,
        });
      }

      // Expose floor reset so terminal-resize.ts can disable the floor
      // before fitAddon.fit(), allowing legitimate resize height changes
      // to pass through the interceptor.
      mt._resetScrollFloor = () => {
        _heightFloor = 0;
        _pendingHeight = 0;
        if (_floorDecayTimer) {
          clearTimeout(_floorDecayTimer);
          _floorDecayTimer = null;
        }
      };

      // Reset height floor on terminal resize (legitimate height change).
      terminal.onResize(mt._resetScrollFloor);
    }
  }
}
