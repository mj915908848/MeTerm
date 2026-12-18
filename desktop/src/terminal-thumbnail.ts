import { Terminal } from '@xterm/xterm';
import { CanvasAddon } from '@xterm/addon-canvas';
import { type AppSettings, getTheme } from './themes';
import type { ManagedTerminal } from './terminal-types';
import { flushThumbnail, thumbnailVersion } from './terminal-thumbnail-feed';

export type ThumbnailCapture = { key: string; version: number; url: string; confirmed: boolean };

export function captureTerminalThumbnail(
  mt: ManagedTerminal | undefined,
  sessionId: string,
  width: number,
  height: number,
  settings: AppSettings | null,
  cache: Map<string, ThumbnailCapture>,
): string | null {
  if (!mt || mt.ended || !mt.thumbnailTerminal) return null;

  flushThumbnail(mt);
  // Skip the PNG encode when nothing changed. A change is captured twice:
  // xterm renders asynchronously, so the first capture after new output
  // may still show the previous frame.
  const key = `${width}x${height}:${settings?.theme ?? ''}`;
  const version = thumbnailVersion(mt);
  const cached = cache.get(sessionId);
  if (cached && cached.key === key && cached.version === version && cached.confirmed) {
    return cached.url;
  }

  try {
    mt.thumbnailTerminal.refresh(0, Math.max(0, mt.thumbnailTerminal.rows - 1));

    const canvases = Array.from(mt.thumbnailContainer.querySelectorAll('.xterm canvas')) as HTMLCanvasElement[];
    if (canvases.length === 0) return null;

    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = width;
    thumbCanvas.height = height;
    const ctx = thumbCanvas.getContext('2d');
    if (!ctx) return null;

    // The thumbnail canvas uses allowTransparency:true, so blank cells are
    // rendered with clearRect (transparent). Fill the output canvas with the
    // theme's solid background first so the thumbnail preview has a proper
    // opaque background matching the terminal's visual appearance.
    const captureTheme = settings ? getTheme(settings.theme) : null;
    if (captureTheme?.background) {
      ctx.fillStyle = captureTheme.background;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.clearRect(0, 0, width, height);
    }

    for (const layer of canvases) {
      if (layer.width <= 0 || layer.height <= 0) continue;
      ctx.drawImage(layer, 0, 0, layer.width, layer.height, 0, 0, width, height);
    }

    const dataUrl = thumbCanvas.toDataURL('image/png');

    if (dataUrl.length < 200) return null;

    const confirmed = !!cached && cached.key === key && cached.version === version;
    cache.set(sessionId, { key, version, url: dataUrl, confirmed });
    return dataUrl;
  } catch {
    return null;
  }
}

export function createThumbnailTerminal(
  settings: AppSettings | null,
  container: HTMLDivElement,
  opts: { fontSize: number; fontFamily: string; fontWeight: number; terminalTheme: any },
): Terminal | null {
  if (settings?.enableThumbnail === false) return null;
  const tt = new Terminal({
    cursorBlink: false,
    fontSize: opts.fontSize,
    fontFamily: opts.fontFamily,
    fontWeight: opts.fontWeight as any,
    fontWeightBold: 'bold',
    // Only the viewport is ever captured; a deep history just costs memory.
    scrollback: 200,
    theme: opts.terminalTheme ? { ...opts.terminalTheme, background: '#00000000' } : undefined,
    allowTransparency: true,
  });
  try { tt.loadAddon(new CanvasAddon()); } catch { /* ignore */ }
  tt.open(container);
  {
    const termAny = tt as any;
    if (termAny._intersectionObserver) termAny._intersectionObserver.disconnect();
    requestAnimationFrame(() => {
      const core = termAny._core;
      core?._renderService?.onIntersectionChange?.(true);
      core?.viewport?.onIntersectionChange?.(true);
    });
  }
  tt.resize(80, 24);
  tt.refresh(0, Math.max(0, tt.rows - 1));
  // Block OSC 10/11/12 color set on thumbnail to prevent opaque background bleed
  tt.parser.registerOscHandler(10, (d: string) => d !== '?');
  tt.parser.registerOscHandler(11, (d: string) => d !== '?');
  tt.parser.registerOscHandler(12, (d: string) => d !== '?');
  tt.parser.registerOscHandler(104, () => true);
  tt.parser.registerOscHandler(110, () => true);
  tt.parser.registerOscHandler(111, () => true);
  tt.parser.registerOscHandler(112, () => true);
  return tt;
}
