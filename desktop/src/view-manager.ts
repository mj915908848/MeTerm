/**
 * view-manager.ts — View mode management and tab activation
 *
 * Extracted from main.ts. Contains:
 * - setViewMode(), showHomeView(), hideHomeView()
 * - showGalleryView(), hideGalleryView()
 * - activateTab() — core tab activation
 * - statusLabel()
 * - openSettings()
 */

import { TabManager } from './tabs';
import { TerminalRegistry } from './terminal';
import { DrawerManager } from './drawer';
import { SidebarManager } from './file-sidebar';
import { AICapsuleManager } from './ai-capsule';
import { loadSettings } from './themes';
import { createSSHHomeView, updateSSHHomeView } from './ssh';
import { createGalleryView, updateGalleryView, startGalleryRefresh, stopGalleryRefresh } from './gallery';
import { t } from './i18n';
import { StatusBar } from './status-bar';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { invoke } from '@tauri-apps/api/core';
import { createUtilityWindow } from './window-utils';
import { ServerInfoPanel } from './server-info-panel';
import {
  showSSHConnectingPlaceholder, removeSSHConnectingPlaceholder,
  hideReclaimButton, hideMasterApprovalOverlay,
  syncReclaimOverlayForActiveTab, syncMasterApprovalForActiveTab,
  } from './overlays';
import {
  isHomeView, isGalleryView, setIsHomeView, setIsGalleryView,
  type ViewMode,
  sshConfigMap, sessionProgressMap,
} from './app-state';
import { connecting } from './ssh-failure';
import { renderSSHFailure } from './ssh-failure-panel';

// ── DOM elements (lazily cached) ──

let _terminalPanelEl: HTMLDivElement | null = null;

function getTerminalPanelEl(): HTMLDivElement {
  if (!_terminalPanelEl) {
    _terminalPanelEl = document.getElementById('terminal-panel') as HTMLDivElement;
  }
  return _terminalPanelEl;
}

// ── Late-bound callbacks (set from main.ts to avoid circular deps) ──

let _renderTabs: () => void = () => {};
let _renderToolbarActions: () => void = () => {};

export function setViewManagerCallbacks(cbs: {
  renderTabs: () => void;
  renderToolbarActions: () => void;
}): void {
  _renderTabs = cbs.renderTabs;
  _renderToolbarActions = cbs.renderToolbarActions;
}

// ── Exported functions ──

export function setViewMode(mode: ViewMode): void {
  setIsHomeView(mode === 'home');
  setIsGalleryView(mode === 'gallery');
  StatusBar.setTerminalView(mode === 'terminal');
}

export function getOrCreateTerminalArea(): HTMLElement {
  const terminalPanelEl = getTerminalPanelEl();
  let area = terminalPanelEl.querySelector(':scope > .terminal-area') as HTMLElement;
  if (!area) {
    area = document.createElement('div');
    area.className = 'terminal-area';
    terminalPanelEl.insertBefore(area, terminalPanelEl.firstChild);
  }
  return area;
}

export async function activateTab(tabId: string): Promise<void> {
  const terminalPanelEl = getTerminalPanelEl();
  setViewMode('terminal');
  hideHomeView();
  hideGalleryView();

  const tab = TabManager.tabs.find((t) => t.id === tabId);
  TerminalRegistry.hideAll(new Set(tab ? [tab.sessionId] : []));
  DrawerManager.hideAll();
  SidebarManager.hideAll();
  AICapsuleManager.hideAll();
  removeSSHConnectingPlaceholder();
  hideReclaimButton();
  hideMasterApprovalOverlay();

  if (!tab) return;

  // If session is still pending (SSH connecting), show placeholder
  if (tab.sessionId.startsWith('pending-')) {
    if (renderSSHFailure(tab, terminalPanelEl)) {
      _renderToolbarActions();
      return;
    }
    if (tab.status === 'connecting') {
      const target = connecting.get(tab);
      if (target) {
        showSSHConnectingPlaceholder(target);
        _renderToolbarActions();
        return;
      }
      const placeholder = document.createElement('div');
      placeholder.id = 'ssh-connecting-placeholder';
      placeholder.role = 'status';
      placeholder.className = 'ssh-connecting-placeholder';
      placeholder.innerHTML =
        `<div class="ssh-connecting-spinner"></div>` +
        `<div class="ssh-connecting-label">${t('connecting')}...</div>`;
      terminalPanelEl.appendChild(placeholder);
      _renderToolbarActions();
      return;
    }
  }

  const focusedSessionId = tab.sessionId;
  TerminalRegistry.mountTo(focusedSessionId, getOrCreateTerminalArea());

  if (DrawerManager.has(focusedSessionId)) {
    const fmMode = loadSettings().fileManagerMode;
    if (fmMode === 'sidebar') {
      if (!SidebarManager.has(focusedSessionId)) {
        SidebarManager.create(focusedSessionId);
      }
      const mainContent = terminalPanelEl.parentElement;
      if (mainContent) {
        SidebarManager.mountTo(focusedSessionId, mainContent);
        if (SidebarManager.isOpen(focusedSessionId)) {
          SidebarManager.show(focusedSessionId);
        }
      }
    } else {
      // Always mount so toggle works; only show if previously open
      DrawerManager.mountTo(focusedSessionId, terminalPanelEl);
      if (DrawerManager.isOpen(focusedSessionId)) {
        DrawerManager.show(focusedSessionId);
      }
    }
  }
  AICapsuleManager.mountTo(focusedSessionId, terminalPanelEl);
  AICapsuleManager.show(focusedSessionId);

  TerminalRegistry.resizeAll();
  syncReclaimOverlayForActiveTab();
  syncMasterApprovalForActiveTab();
  // Keep the left-docked server info panel pointed at the tab being activated.
  ServerInfoPanel.syncToActiveSession();
  _renderToolbarActions();
}

/** Label the status bar's connection capsule shows for a session. */
export function connectionLabelFor(sessionId: string | null): string {
  const ssh = sessionId ? sshConfigMap.get(sessionId) : undefined;
  if (ssh) return `${ssh.username}@${ssh.host}`;
  return t('statusLocal');
}

let lastSyncedConnection: { sessionId: string; status: string } | null = null;

/**
 * Follow the active session's own status changes (auto-reconnect going to
 * "reconnecting" and back, a session ending) into the status bar. Tab
 * switches and explicit connects set the bar themselves with their own
 * labels, so only a change on the *same* session is pushed from here.
 */
export function syncConnectionStatusBar(): void {
  const tab = TabManager.tabs.find((t) => t.id === TabManager.activeTabId);
  const sessionId = TabManager.getActiveSessionId();
  if (isHomeView || isGalleryView || !tab || !sessionId) {
    lastSyncedConnection = null;
    return;
  }
  const prev = lastSyncedConnection;
  lastSyncedConnection = { sessionId, status: tab.status };
  if (!prev || prev.sessionId !== sessionId || prev.status === tab.status) return;
  StatusBar.setConnection(tab.status, connectionLabelFor(sessionId));
}

export function statusLabel(status: string): string {
  if (status === 'connecting') return t('connecting');
  if (status === 'connected') return t('connected');
  if (status === 'reconnecting') return t('reconnecting');
  if (status === 'ended') return t('ended');
  if (status === 'notfound') return t('sessionNotFound');
  return t('disconnected');
}

export function showHomeView(): void {
  const terminalPanelEl = getTerminalPanelEl();
  setViewMode('home');
  TerminalRegistry.hideAll();
  DrawerManager.hideAll();
  SidebarManager.hideAll();
  AICapsuleManager.hideAll();
  hideGalleryView();
  removeSSHConnectingPlaceholder();
  hideReclaimButton();
  const existingHome = document.getElementById('home-view');
  if (!existingHome) {
    const homeView = createSSHHomeView();
    terminalPanelEl.appendChild(homeView);
  }
  updateSSHHomeView();
  // No session is displayed on the home view — hide the server info panel
  // (its pinned state is remembered, so it returns with the next tab).
  ServerInfoPanel.syncToActiveSession();
  _renderToolbarActions();

  // Reset status bar when no active connection is displayed
  StatusBar.setConnection('disconnected');
  StatusBar.setLatency(null);
}

export function hideHomeView(): void {
  const homeView = document.getElementById('home-view');
  if (homeView) {
    homeView.remove();
  }
}

export function showGalleryView(): void {
  const terminalPanelEl = getTerminalPanelEl();
  setViewMode('gallery');
  TerminalRegistry.hideAll();
  DrawerManager.hideAll();
  SidebarManager.hideAll();
  AICapsuleManager.hideAll();
  hideHomeView();
  removeSSHConnectingPlaceholder();
  hideReclaimButton();
  const existingGallery = document.getElementById('gallery-view');
  if (!existingGallery) {
    const galleryView = createGalleryView();
    terminalPanelEl.appendChild(galleryView);
  }
  updateGalleryView();
  startGalleryRefresh();
  // The gallery shows sessions as thumbnails in a grid, not one terminal on
  // screen — like the home view it displays no single session, so the left dock
  // must step aside (syncToActiveSession keeps the pin and hides the panel).
  ServerInfoPanel.syncToActiveSession();
  _renderToolbarActions();
}

export function hideGalleryView(): void {
  const galleryView = document.getElementById('gallery-view');
  if (galleryView) {
    galleryView.remove();
  }
  stopGalleryRefresh();
}

export async function openSettings(tab?: string, query?: string): Promise<void> {
  // Check if settings window already exists
  const existing = await WebviewWindow.getByLabel('settings');
  if (existing) {
    if (query || tab) await existing.emitTo('settings', 'settings-navigate', { tab, query });
    void existing.show();
    void existing.setFocus();
    return;
  }

  // Create window from Rust side to ensure .transparent(true) works on macOS
  let settingsUrl = '?window=settings';
  if (tab) settingsUrl += `&tab=${encodeURIComponent(tab)}`;

  // The native window allowlist only accepts a tab. Keep user input out of URLs
  // and wait for the settings webview to install its navigation listener.
  let cancelNavigation: (() => void) | undefined;
  if (query) {
    const { listen, emitTo } = await import('@tauri-apps/api/event');
    const stop = await listen('settings-ready', () => {
      cancelNavigation?.();
      void emitTo('settings', 'settings-navigate', { query });
    });
    const timeout = setTimeout(stop, 10000);
    cancelNavigation = () => { clearTimeout(timeout); stop(); };
  }

  try {
    await createUtilityWindow({
      label: 'settings',
      url: settingsUrl,
      title: t('settings'),
      width: 720,
      height: 520,
      resizable: true,
    });
    // Show after a brief delay for rendering
    const win = await WebviewWindow.getByLabel('settings');
    if (win) {
      setTimeout(async () => {
        const w = await WebviewWindow.getByLabel('settings');
        if (w) void w.show().then(() => w.setFocus());
      }, 150);
    }
  } catch (e) {
    cancelNavigation?.();
    console.error('Failed to create settings window:', e);
  }
}
