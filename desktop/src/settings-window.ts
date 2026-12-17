import {
  loadSettings,
  type AppSettings,
  resolveIsDark,
  getEffectiveTheme,
  updateSettings,
  flushSettingsSecrets,
} from './themes';
import { createSettingsPanel } from './settings';
import { suppressNativeContextMenu } from './context-menu';
import { initLanguage, setLanguage, t } from './i18n';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { revealAfterPaint } from './window-utils';
import { readText as clipboardReadText } from '@tauri-apps/plugin-clipboard-manager';
import { applyVibrancy } from './appearance';
import { changedSettingKeys, createTrailingThrottle, SETTINGS_PANEL_KEYS } from './settings-sync';

const ua = navigator.userAgent.toLowerCase();
const isWindowsPlatform = ua.includes('windows');
const needsCustomControls = isWindowsPlatform;

function resolveThemeAttr(colorScheme: string): string {
  if (colorScheme === 'darker') return 'darker';
  if (colorScheme === 'navy') return 'navy';
  if (colorScheme === 'light') return 'light';
  if (colorScheme === 'auto') return resolveIsDark('auto') ? 'dark' : 'light';
  return 'dark';
}

function applyTheme(settings: AppSettings): void {
  document.documentElement.dataset.theme = resolveThemeAttr(settings.colorScheme);
  document.documentElement.dataset.accent = settings.accentColor;
}

function createCustomTitleBar(): HTMLElement {
  const titleBar = document.createElement('div');
  titleBar.className = 'settings-titlebar';

  // Drag region
  const dragRegion = document.createElement('div');
  dragRegion.className = 'settings-titlebar-drag';
  dragRegion.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    void getCurrentWindow().startDragging();
  });

  // Title text
  const title = document.createElement('span');
  title.className = 'settings-titlebar-title';
  title.textContent = t('settings');

  dragRegion.appendChild(title);
  titleBar.appendChild(dragRegion);

  // Close button
  const closeBtn = document.createElement('button');
  closeBtn.className = 'settings-titlebar-close';
  closeBtn.type = 'button';
  closeBtn.innerHTML = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1 9 9M9 1 1 9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>';
  closeBtn.onclick = () => { void getCurrentWindow().close(); };
  titleBar.appendChild(closeBtn);

  return titleBar;
}

export function initSettingsWindow(): void {
  // Without this every right-click the app does not handle itself — a slider, a
  // button, the tab strip, empty space — fell through to WKWebView's own menu:
  // "Reload" and "Inspect Element", in English, in a window that is not a browser.
  // "Reload" would also throw away the settings on screen. Text fields are not
  // exempted: they get the app's own cut / copy / paste / select all, which works
  // here because the settings window's capability already allows the clipboard
  // (capabilities/default.json). A dropdown keeps the platform menu — see
  // suppressNativeContextMenu().
  suppressNativeContextMenu();
  initLanguage();
  let settings = loadSettings();
  setLanguage(settings.language);
  applyTheme(settings);

  // Platform class for CSS
  document.documentElement.classList.toggle('platform-windows', isWindowsPlatform);

  // Hide main app UI
  const app = document.getElementById('app');
  if (app) app.style.display = 'none';

  // Create settings container
  document.body.classList.add('settings-window-mode');

  void applyVibrancy(settings.enableVibrancy);

  const appendTarget = document.body;

  // On Windows: add custom title bar (no native decorations)
  // On macOS: add drag region for overlay title bar
  if (needsCustomControls) {
    appendTarget.appendChild(createCustomTitleBar());
  } else {
    const dragRegion = document.createElement('div');
    dragRegion.className = 'overlay-drag-region';
    dragRegion.setAttribute('data-tauri-drag-region', '');
    appendTarget.appendChild(dragRegion);
  }

  const container = document.createElement('div');
  container.id = 'settings-window-container';
  appendTarget.appendChild(container);

  const urlTab = new URLSearchParams(window.location.search).get('tab') || undefined;

  // Other windows reload credentials from Keychain on this event, so do not
  // notify them before the serialized secret write has completed. A slider
  // fires many changes a second and every one used to make each window reload
  // fonts and re-theme all terminals; coalesce them into one per interval.
  const broadcast = createTrailingThrottle(() => {
    void flushSettingsSecrets()
      .then(() => emit('settings-changed'))
      .catch(error => console.warn('[settings] Credential update failed; value remains dirty:', error));
  }, 100);
  window.addEventListener('pagehide', () => broadcast.flush());

  function renderPanel(): void {
    // Keep the user's place when the panel is rebuilt for an outside change.
    const activeTab = container.querySelector<HTMLElement>('.settings-nav-item.active')?.dataset.tab;
    const previousTab = activeTab ?? container.querySelector<HTMLElement>('.settings-panel')?.dataset.tab;
    const query = container.querySelector<HTMLInputElement>('.settings-discovery .settings-search')?.value;
    const scrollTop = container.querySelector<HTMLElement>('.settings-content')?.scrollTop ?? 0;
    container.innerHTML = '';
    const panel = createSettingsPanel({
      settings,
      initialTab: previousTab ?? urlTab,
      onSettingsChange: (newSettings) => {
        settings = newSettings;
        applyTheme(settings);

        const effectiveTheme = getEffectiveTheme(settings);
        if (effectiveTheme !== settings.theme) {
          settings = updateSettings({ theme: effectiveTheme });
        }

        // Update native window title bar theme
        const nativeTheme = resolveThemeAttr(settings.colorScheme) === 'light' ? 'light' as const : 'dark' as const;
        void getCurrentWindow().setTheme(nativeTheme);

        // Update vibrancy for this window
        void applyVibrancy(settings.enableVibrancy);

        broadcast.schedule();
      },
      onLanguageChange: () => {
        broadcast.flush();
        void emit('settings-changed');
        renderPanel();
      },
    });
    container.appendChild(panel);
    const search = panel.querySelector<HTMLInputElement>('.settings-search');
    if (query && search) {
      search.value = query;
      search.dispatchEvent(new Event('input'));
    }
    const content = panel.querySelector<HTMLElement>('.settings-content');
    if (content) content.scrollTop = scrollTop;
  }

  renderPanel();
  function navigate({ tab, query }: { tab?: string; query?: string }) {
    if (tab) {
      const buttons = container.querySelectorAll<HTMLElement>('.settings-nav-item');
      Array.from(buttons).find(btn => btn.dataset.tab === tab)?.click();
    }
    const search = container.querySelector<HTMLInputElement>('.settings-discovery .settings-search');
    if (search && query) {
      search.value = query;
      search.dispatchEvent(new Event('input'));
      search.focus();
      search.select();
    }
  }
  void listen<{ tab?: string; query?: string }>('settings-navigate', event => navigate(event.payload))
    .then(() => emit('settings-ready'));
  document.addEventListener('keydown', event => {
    if (event.target instanceof Element && event.target.closest('[data-recording]')) return;
    if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)
      || event.key.toLowerCase() !== 'f' || document.querySelector('dialog[open]')) return;
    const search = container.querySelector<HTMLInputElement>('.settings-discovery .settings-search');
    if (!search) return;
    event.preventDefault();
    search.focus();
    search.select();
  }, true);

  // Follow changes made elsewhere (e.g. Cmd/Ctrl +/- font size in the main
  // window). This window's own broadcasts arrive here too and find nothing new.
  // While a text field is being edited the rebuild waits, so typing is not lost.
  let resyncPending = false;
  const isEditingText = () => {
    const el = document.activeElement;
    return !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range'].includes((el as HTMLInputElement).type)));
  };
  const resync = () => {
    const latest = loadSettings();
    const shown = changedSettingKeys(settings, latest).some((k) => SETTINGS_PANEL_KEYS.has(k));
    settings = latest;
    if (!shown) return;
    if (isEditingText()) { resyncPending = true; return; }
    setLanguage(settings.language);
    applyTheme(settings);
    renderPanel();
  };
  void listen('settings-changed', resync);
  document.addEventListener('focusout', () => {
    if (!resyncPending) return;
    // focusout fires before focus moves on; wait for the new activeElement.
    setTimeout(() => {
      if (!resyncPending || isEditingText()) return;
      resyncPending = false;
      setLanguage(settings.language);
      applyTheme(settings);
      renderPanel();
    });
  });

  // The window is resizable; below this the sidebar and a two-column card row
  // no longer fit side by side.
  void getCurrentWindow().setMinSize(new LogicalSize(600, 420)).catch(() => { /* older shells */ });

  void revealAfterPaint(getCurrentWindow().label);

  // macOS native menu accelerators emit Tauri events instead of performing
  // native actions. Wire them to document.execCommand so Cmd+C/V/X/A work
  // in the settings window's standard input fields.
  const windowLabel = getCurrentWindow().label;
  const isForThis = (p: { target_window: string }) => p.target_window === windowLabel;
  void listen<{ target_window: string }>('menu-undo', (e) => { if (isForThis(e.payload)) document.execCommand('undo'); });
  void listen<{ target_window: string }>('menu-redo', (e) => { if (isForThis(e.payload)) document.execCommand('redo'); });
  void listen<{ target_window: string }>('menu-cut', (e) => { if (isForThis(e.payload)) document.execCommand('cut'); });
  void listen<{ target_window: string }>('menu-copy', (e) => { if (isForThis(e.payload)) document.execCommand('copy'); });
  void listen<{ target_window: string }>('menu-paste', (e) => {
    if (!isForThis(e.payload)) return;
    // document.execCommand('paste') is blocked in WKWebView — use clipboard API +
    // insertText so the change goes through the browser's undo stack.
    void clipboardReadText().then((text) => {
      if (!text) return;
      const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
        el.focus();
        // insertText goes through the undo stack (unlike setting .value directly)
        if (!document.execCommand('insertText', false, text)) {
          // Fallback if insertText is unsupported
          const s = el.selectionStart ?? el.value.length;
          const end = el.selectionEnd ?? el.value.length;
          el.value = el.value.slice(0, s) + text + el.value.slice(end);
          el.selectionStart = el.selectionEnd = s + text.length;
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    });
  });
  void listen<{ target_window: string }>('menu-select-all', (e) => {
    if (!isForThis(e.payload)) return;
    const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
      el.select();
    } else {
      document.execCommand('selectAll');
    }
  });
}
