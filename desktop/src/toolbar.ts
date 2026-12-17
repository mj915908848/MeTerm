import { renderHostNavigator } from './terminal-hosts';
import { shortcutLabel } from './shortcuts';
/**
 * toolbar.ts — Toolbar rendering and Windows app menu
 *
 * Extracted from main.ts. Contains:
 * - renderToolbarActions()
 * - showWindowsToolbarMenu()
 * - setupToolbarDrag()
 * - WIN_ICON_* constants
 */

import { renderTerminalTools, type ToolButtons } from './terminal-tools';
import { TabManager } from './tabs';
import { icon } from './icons';
import { t } from './i18n';
import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { confirmSystem, showInfoSystem, requestQuitWithConfirm } from './window-lifecycle';
import { updateSSHHomeView, exportConnectionsToFile, formatSSHExportResult, importConnectionsFromJSON } from './ssh';
import { showHomeView, showGalleryView, openSettings } from './view-manager';
import { createNewSession, duplicateSession, closeAllSessions, createNewWindowNearCurrent } from './session-actions';
import { renderTabs } from './tab-renderer';
import { sshConfigMap, settings, isHomeView, isGalleryView, isWindowsPlatform, isMacPlatform, supportsConnectionWorkflow } from './app-state';
import { DrawerManager } from './drawer';
import { AICapsuleManager } from './ai-capsule';
import { toggleFileManager, isFileManagerOpen } from './file-manager-toggle';
import { ServerInfoPanel, hasRemoteServerInfo } from './server-info-panel';
import { NEW_ACTIONS } from './connection-sidebar';
import { sessionMenu } from './session-menu';
import { isQuickSwitcherOpen, openQuickSwitcher, toggleQuickSwitcher } from './quick-switcher';
import appIconUrl from '../src-tauri/icons/icon.svg';

/** Platforms that need custom window controls (no native overlay titlebar). */
const needsCustomControls = isWindowsPlatform;

// ── Always-on-top state ──

let isAlwaysOnTop = false;

// Re-render the toolbar when the AI chat side panel opens / minimizes / closes
// from anywhere — the panel's own ✕ and − buttons, Esc in the AI bar, the
// history popup, auto-open on connect — so the agent button's active state can
// never go stale. The announcement is dispatched by ai-capsule-chat-ops.ts on
// every state change. Registered once, lazily, from renderToolbarActions.
let _aiChatToggleHooked = false;

async function toggleAlwaysOnTop(): Promise<void> {
  const win = getCurrentWindow();
  isAlwaysOnTop = !isAlwaysOnTop;
  await win.setAlwaysOnTop(isAlwaysOnTop);
  renderToolbarActions();
}

/** Get current always-on-top state. */
export function getAlwaysOnTop(): boolean {
  return isAlwaysOnTop;
}

// ── DOM elements (lazily cached) ──

let _toolbarLeftEl: HTMLDivElement | null = null;
let _toolbarRightEl: HTMLDivElement | null = null;

function getToolbarLeftEl(): HTMLDivElement {
  if (!_toolbarLeftEl) _toolbarLeftEl = document.getElementById('window-toolbar-left') as HTMLDivElement;
  return _toolbarLeftEl;
}

function getToolbarRightEl(): HTMLDivElement {
  if (!_toolbarRightEl) _toolbarRightEl = document.getElementById('window-toolbar-right') as HTMLDivElement;
  return _toolbarRightEl;
}

// ── Late-bound callbacks ──

let _showShellContextMenu: (e: MouseEvent, anchor?: HTMLElement) => void = () => {};

export function setToolbarCallbacks(cbs: {
  showShellContextMenu: (e: MouseEvent, anchor?: HTMLElement) => void;
}): void {
  _showShellContextMenu = cbs.showShellContextMenu;
}

// ── SVG icons for Windows title-bar window controls ──

export const WIN_ICON_MINIMIZE = '<svg width="10" height="1" viewBox="0 0 10 1" aria-hidden="true"><rect width="10" height="1" fill="currentColor"/></svg>';
export const WIN_ICON_MAXIMIZE = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="0.6" y="0.6" width="8.8" height="8.8" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';
export const WIN_ICON_RESTORE  = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="2.6" y="0.6" width="6.8" height="6.8" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M0.6 2.6v6.8h6.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
export const WIN_ICON_CLOSE    = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1 9 9M9 1 1 9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>';

// ── Windows toolbar menu ──

export function showWindowsToolbarMenu(anchor: HTMLElement): void {
  const existing = document.getElementById('app-toolbar-menu');
  if (existing) {
    existing.remove();
  }

  const menu = document.createElement('div');
  menu.id = 'app-toolbar-menu';
  menu.className = 'custom-context-menu app-toolbar-menu';

  const addItem = (label: string, onClick: () => void | Promise<void>, disabled = false): void => {
    const item = document.createElement('button');
    item.className = 'custom-context-menu-item';
    item.type = 'button';
    item.textContent = label;
    item.disabled = disabled;
    item.onclick = () => {
      cleanup();
      void onClick();
    };
    menu.appendChild(item);
  };

  const addDivider = (): void => {
    menu.appendChild(document.createElement('div')).className = 'custom-context-menu-divider';
  };

  const addCheckItem = (label: string, checked: boolean, onClick: () => void | Promise<void>): HTMLButtonElement => {
    const item = document.createElement('button');
    item.className = 'custom-context-menu-item';
    item.type = 'button';
    item.textContent = checked ? `✓ ${label}` : `    ${label}`;
    item.onclick = () => {
      cleanup();
      void onClick();
    };
    menu.appendChild(item);
    return item;
  };

  addItem(t('appMenuNewWindow'), async () => {
    await createNewWindowNearCurrent();
  });
  addItem(t('contextMenuHome'), () => {
    showHomeView();
    renderTabs();
  });
  addItem(t('newTerminal'), async () => {
    await createNewSession();
  });
  addItem(t('settings'), () => {
    openSettings();
  });
  addDivider();
  addItem(
    t('appMenuImportConnections'),
    async () => {
      const filePath = await openDialog({
        multiple: false,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (filePath) {
        try {
          const json = await readTextFile(filePath as string);
          const result = await importConnectionsFromJSON(json);
          updateSSHHomeView();
          await showInfoSystem(`${result.count} ${t('sshImportCount')}`, t('sshImportSuccess'));
        } catch {
          await showInfoSystem(t('sshImportInvalidFormat'), t('sshImportFailed'));
        }
      }
    },
  );
  addItem(
    t('appMenuExportConnections'),
    async () => {
      try {
        const result = await exportConnectionsToFile();
        if (result === undefined) {
          await showInfoSystem(t('sshNoConnectionsToExport'), t('appName'));
          return;
        }
        if (result) {
          await showInfoSystem(formatSSHExportResult(result), t('sshExportSuccess'));
        }
      } catch {
        await showInfoSystem(t('sshExportFailed'), t('appName'));
      }
    },
  );
  addItem(
    t('appMenuCloseAllSessions'),
    async () => {
      if (TabManager.tabs.length === 0) return;
      const confirmed = await confirmSystem(t('confirmCloseAllSessions'));
      if (!confirmed) return;
      await closeAllSessions();
    },
    TabManager.tabs.length === 0,
  );
  addDivider();
  addItem(t('appMenuCloseWindow'), async () => {
    // Trigger window close request (will go through hide-to-tray logic)
    await emit('window-close-requested', { target_window: getCurrentWindow().label });
  });
  addItem(t('appMenuQuit'), async () => {
    await requestQuitWithConfirm();
  });

  document.body.appendChild(menu);

  const rect = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(6, rect.left)}px`;
  menu.style.top = `${rect.bottom + 6}px`;

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const menuRect = menu.getBoundingClientRect();
  if (menuRect.right > viewportWidth - 6) {
    menu.style.left = `${Math.max(6, viewportWidth - menuRect.width - 6)}px`;
  }
  if (menuRect.bottom > viewportHeight - 6) {
    menu.style.top = `${Math.max(6, rect.top - menuRect.height - 6)}px`;
  }

  const onPointerDown = (event: MouseEvent): void => {
    const target = event.target as Node | null;
    if (!target) return;
    if (menu.contains(target) || anchor.contains(target)) return;
    cleanup();
  };

  const cleanup = (): void => {
    menu.remove();
    document.removeEventListener('mousedown', onPointerDown, true);
    window.removeEventListener('blur', cleanup);
  };

  window.addEventListener('blur', cleanup);
  requestAnimationFrame(() => {
    document.addEventListener('mousedown', onPointerDown, true);
  });
}

// ── Main toolbar rendering ──

export function renderToolbarActions(): void {
  if (!_aiChatToggleHooked) {
    _aiChatToggleHooked = true;
    if (supportsConnectionWorkflow) {
      const refresh = () => queueMicrotask(renderToolbarActions);
      window.addEventListener('meterm-server-conn-updated', refresh);
      document.addEventListener('file-panel-toggled', refresh);
    }
    document.addEventListener('ai-chat-toggled', () => renderToolbarActions());
  }

  const toolbarLeftEl = getToolbarLeftEl();
  const toolbarRightEl = getToolbarRightEl();

  toolbarLeftEl.innerHTML = '';
  toolbarRightEl.innerHTML = '';

  // On Windows/Linux: show app icon as the leftmost element in the toolbar.
  // Clicking it opens the app menu (same as the ≡ button).
  if (needsCustomControls) {
    const appIconBtn = document.createElement('button');
    appIconBtn.className = 'toolbar-app-icon-btn';
    appIconBtn.type = 'button';
    appIconBtn.title = t('appMenuTitle');
    appIconBtn.innerHTML = `<img class="toolbar-app-icon-img" src="${appIconUrl}" alt="App" />`;
    appIconBtn.onclick = (event) => {
      event.stopPropagation();
      showWindowsToolbarMenu(appIconBtn);
    };
    toolbarLeftEl.appendChild(appIconBtn);
  }

  // Back to the home view. Sits first in the row because it switches what the
  // window shows — the same job the gallery button does further along, and the
  // only way back to the connection manager while a terminal is open.
  const homeViewBtn = document.createElement('button');
  homeViewBtn.className = `toolbar-action-btn home-toggle-btn${isHomeView ? ' active' : ''}`;
  homeViewBtn.type = 'button';
  homeViewBtn.title = t('toolbarHome');
  homeViewBtn.innerHTML = `<span class="tab-icon">${icon('home')}</span>`;
  homeViewBtn.onclick = () => {
    showHomeView();
    renderTabs();
  };
  toolbarLeftEl.appendChild(homeViewBtn);

  // Connection quick switcher — second in the row, directly after the home
  // button (asked for in v0.2.18): both are "take me somewhere else in the app"
  // entries, so they stay adjacent. Session-scoped tools follow.
  const connBtn = document.createElement('button');
  connBtn.className = `toolbar-action-btn conn-toggle-btn${isQuickSwitcherOpen() ? ' active' : ''}`;
  connBtn.type = 'button';
  connBtn.title = `${t('connectionsWindowTitle')} (${isMacPlatform ? '⌘⇧O' : 'Ctrl+Shift+O'})`;
  connBtn.innerHTML = `<span class="tab-icon">${icon(supportsConnectionWorkflow ? 'search' : 'server')}</span>`;
  connBtn.onclick = () => { toggleQuickSwitcher(); };
  if (isMacPlatform || isWindowsPlatform) {
    connBtn.title = t('globalSearch') + ' (' + shortcutLabel('search', settings?.shortcuts, isMacPlatform) + ')';
    connBtn.setAttribute('aria-label', connBtn.title);
    connBtn.dataset.key = shortcutLabel('search', settings?.shortcuts, isMacPlatform);
    if (!isHomeView) toolbarRightEl.appendChild(connBtn);
  } else toolbarLeftEl.appendChild(connBtn);

  // Session-scoped buttons: the server-info panel and the file manager both need
  // an active terminal.
  const hasActiveSession = TabManager.tabs.length > 0 && !isHomeView && !isGalleryView;

  const tools: ToolButtons = {};
  if (supportsConnectionWorkflow) renderHostNavigator(toolbarLeftEl, hasActiveSession);
  const siSessionId = TabManager.getActiveSessionId() ?? null;
  if (hasActiveSession && hasRemoteServerInfo(siSessionId)) {
    const siBtn = document.createElement('button');
    siBtn.className = `toolbar-action-btn server-info-toggle-btn${ServerInfoPanel.isOpen() ? ' active' : ''}`;
    siBtn.type = 'button';
    siBtn.title = t('serverInfoToggle');
    siBtn.innerHTML = `<span class="tab-icon">${icon('monitor')}</span>`;
    siBtn.onclick = () => { ServerInfoPanel.toggle(); };
    if (supportsConnectionWorkflow) tools.monitor = siBtn;
    else toolbarLeftEl.appendChild(siBtn);
  }

  // File manager toggle button — only when tabs exist and not in home/gallery view
  if (hasActiveSession) {
    const activeSessionId = TabManager.getActiveSessionId();
    const hasFm = activeSessionId && DrawerManager.has(activeSessionId);
    if (hasFm) {
      const fmBtn = document.createElement('button');
      fmBtn.className = `toolbar-action-btn ${isFileManagerOpen(activeSessionId) ? 'active' : ''}`;
      fmBtn.type = 'button';
      fmBtn.title = t('fileManager');
      fmBtn.innerHTML = `<span class="tab-icon">${icon('folder')}</span>`;
      fmBtn.onclick = () => {
        toggleFileManager(activeSessionId, supportsConnectionWorkflow ? 'rail' : 'external');
      };
      if (supportsConnectionWorkflow) tools.files = fmBtn;
      else toolbarLeftEl.appendChild(fmBtn);
    }
  }

  if (settings?.enableThumbnail !== false) {
    const galleryBtn = document.createElement('button');
    galleryBtn.className = `toolbar-action-btn ${isGalleryView ? 'active' : ''}`;
    galleryBtn.type = 'button';
    galleryBtn.title = t('sessionsGallery');
    galleryBtn.innerHTML = `<span class="tab-icon">${icon('gallery')}</span>`;
    galleryBtn.onclick = () => {
      showGalleryView();
      renderTabs();
    };
    toolbarLeftEl.appendChild(galleryBtn);
  }

  const newBtn = document.createElement('button');
  newBtn.className = 'toolbar-action-btn';
  newBtn.type = 'button';
  const duplicateId = supportsConnectionWorkflow && hasActiveSession && siSessionId
    && (sshConfigMap.has(siSessionId)) ? siSessionId : null;
  newBtn.title = t('sshNewConnection');
  newBtn.setAttribute('aria-label', newBtn.title);
  newBtn.setAttribute('aria-haspopup', 'menu');
  newBtn.setAttribute('aria-expanded', 'false');
  newBtn.innerHTML = `<span class="tab-icon">${icon('plus')}</span>`;
  let closeMenu: (() => void) | undefined;
  newBtn.onclick = () => {
    if (newBtn.getAttribute('aria-expanded') === 'true') return closeMenu?.();
    document.getElementById('custom-context-menu')?.remove();
    const rect = newBtn.getBoundingClientRect();
    const menu = document.createElement('div');
    menu.id = 'custom-context-menu';
    menu.className = 'custom-context-menu';
    menu.setAttribute('aria-label', newBtn.title);
    menu.style.left = rect.left + 'px';
    menu.style.top = rect.bottom + 4 + 'px';
    const { addItem, addDivider, open, dismiss } = sessionMenu(menu, newBtn);
    closeMenu = dismiss;
    for (const action of NEW_ACTIONS) addItem(t(action.labelKey), action.action, false, action.iconName);
    addItem(t('sshSavedConnections'), openQuickSwitcher, false, 'search');
    if (duplicateId) {
      addDivider();
      addItem(t('openAnotherSession'), () => void duplicateSession(duplicateId), false, 'copy', 'duplicate');
    }
    open();
  };
  newBtn.addEventListener('contextmenu', (e) => {
    closeMenu?.();
    _showShellContextMenu(e, newBtn);
  });
  toolbarLeftEl.appendChild(newBtn);


  // AI agent button — toggles the AI chat side panel for the active session.
  // Only shown when a terminal tab is
  // active (the AI capsule is session-scoped).
  if (TabManager.tabs.length > 0 && !isHomeView && !isGalleryView) {
    const agentSessionId = TabManager.getActiveSessionId();
    if (agentSessionId) {
      const chatOpen = AICapsuleManager.isChatSidebarOpen(agentSessionId);
      const agentBtn = document.createElement('button');
      agentBtn.className = `toolbar-icon-btn ai-agent-btn${chatOpen ? ' active' : ''}`;
      agentBtn.type = 'button';
      agentBtn.title = t('toolbarAiAgent');
      agentBtn.innerHTML = supportsConnectionWorkflow
        ? icon('ai')
        : '<span class="ai-agent-text">AI</span>';
      agentBtn.onclick = () => {
        // Every open/minimize/close of the chat panel announces
        // 'ai-chat-toggled' from the ops layer (see ai-capsule-chat-ops.ts), so
        // the button repaints through the listener registered above — including
        // when the panel is closed from its own header ✕ or by Esc.
        AICapsuleManager.toggleChatSidebar(agentSessionId);
      };
      if (supportsConnectionWorkflow) tools.ai = agentBtn;
      else toolbarRightEl.appendChild(agentBtn);
    }
  }

  // Always-on-top (pin) button: only show when there are terminal tabs
  if (TabManager.tabs.length > 0) {
    const aotBtn = document.createElement('button');
    aotBtn.className = `toolbar-icon-btn always-on-top-btn${isAlwaysOnTop ? ' active' : ''}`;
    aotBtn.type = 'button';
    aotBtn.title = isAlwaysOnTop ? t('toolbarUnpinFromTop') : t('toolbarAlwaysOnTop');
    aotBtn.innerHTML = `<span class="tab-icon">${icon('pin')}</span>`;
    aotBtn.onclick = () => { void toggleAlwaysOnTop(); };
    toolbarRightEl.appendChild(aotBtn);
  }

  if (supportsConnectionWorkflow) {
    const gear = document.createElement('button');
    gear.className = 'toolbar-action-btn settings-action';
    gear.type = 'button';
    gear.title = t('settings');
    gear.innerHTML = `<span class="tab-icon">${icon('settings')}</span>`;
    gear.onclick = () => openSettings();
    if (hasActiveSession) tools.settings = gear;
    else toolbarRightEl.appendChild(gear);
  }

  if (needsCustomControls) {
    // Visual separator between app buttons and OS window controls
    const sep = document.createElement('div');
    sep.className = 'win-controls-separator';
    toolbarRightEl.appendChild(sep);

    // Minimize
    const minBtn = document.createElement('button');
    minBtn.className = 'win-control-btn win-minimize-btn';
    minBtn.type = 'button';
    minBtn.title = t('windowMinimize');
    minBtn.innerHTML = WIN_ICON_MINIMIZE;
    minBtn.onclick = () => { void getCurrentWindow().minimize(); };
    toolbarRightEl.appendChild(minBtn);

    // Maximize / Restore — icon is updated by the resize listener
    const maxBtn = document.createElement('button');
    maxBtn.className = 'win-control-btn win-maximize-btn';
    maxBtn.type = 'button';
    maxBtn.innerHTML = WIN_ICON_MAXIMIZE;
    maxBtn.onclick = async () => {
      const isMax = await getCurrentWindow().isMaximized();
      if (isMax) {
        void getCurrentWindow().unmaximize();
      } else {
        void getCurrentWindow().maximize();
      }
    };
    toolbarRightEl.appendChild(maxBtn);
    // Sync icon to current maximize state immediately
    void getCurrentWindow().isMaximized().then((isMax) => {
      maxBtn.innerHTML = isMax ? WIN_ICON_RESTORE : WIN_ICON_MAXIMIZE;
      maxBtn.title = isMax ? t('windowRestore') : t('windowMaximize');
    });

    // Close — goes through the existing confirmation-dialog flow
    const closeBtn = document.createElement('button');
    closeBtn.className = 'win-control-btn win-close-btn';
    closeBtn.type = 'button';
    closeBtn.title = t('windowClose');
    closeBtn.innerHTML = WIN_ICON_CLOSE;
    closeBtn.onclick = () => { void getCurrentWindow().close(); };
    toolbarRightEl.appendChild(closeBtn);
  }
  renderTerminalTools(tools, renderToolbarActions);
}

// ── Toolbar drag ──

export function setupToolbarDrag(): void {
  const dragLayer = document.getElementById('window-toolbar-drag-layer');
  if (!dragLayer) return;
  dragLayer.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    void getCurrentWindow().startDragging();
  });
}
