/**
 * session-actions.ts — Session lifecycle operations
 *
 * Extracted from main.ts. Contains:
 * - createNewSession()
 * - duplicateSession()
 * - closeAllSessions()
 * - ensureMeTermReady()
 * - createNewWindowNearCurrent()
 */

import { t } from './i18n';
import { waitForMeTerm } from './connection';
import { TabManager } from './tabs';
import { DrawerManager } from './drawer';
import { getDefaultShellPath } from './context-menu';
import { connectToAsset } from './jumpserver-handler';
import { SplitPaneManager } from './split-pane';
import { StatusBar } from './status-bar';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { createWindowAtPosition } from './window-utils';
import { activateTab, showHomeView, connectionLabelFor } from './view-manager';
import {
  port, authToken, metermReady, setPort, setAuthToken, setMetermReady,
  settings,
  sshConfigMap,
  jumpServerConfigMap,
} from './app-state';

// ── Late-bound callbacks ──

let _renderTabs: () => void = () => {};
let _renderToolbarActions: () => void = () => {};

export function setSessionActionsCallbacks(cbs: {
  renderTabs: () => void;
  renderToolbarActions: () => void;
}): void {
  _renderTabs = cbs.renderTabs;
  _renderToolbarActions = cbs.renderToolbarActions;
}

// ── Exported functions ──

// Always go through the normal connection workflow. JumpServer metadata
// cannot be used as credentials for a direct SSH login.
export async function duplicateSession(id: string): Promise<void> {
  if (!id || id.startsWith('pending-') || !TabManager.findTabBySessionId(id)) return;
  const jump = jumpServerConfigMap.get(id);
  if (jump) {
    await connectToAsset(jump.config, jump.asset, jump.account);
    return;
  }
  const config = sshConfigMap.get(id);
  if (config) {
    document.dispatchEvent(new CustomEvent('ssh-clone-session', { detail: config }));
  } else {
    await createNewSession();
  }
}

export async function createNewSession(shell?: string, cwd?: string): Promise<void> {
  const ready = await ensureMeTermReady();
  if (!ready) {
    return;
  }
  // Use configured default shell when no specific shell is requested.
  // Resolve from cached shell list so the tab title matches the actual shell.
  const effectiveShell = shell || settings.defaultShell || getDefaultShellPath() || undefined;
  await TabManager.addTab(port, authToken, effectiveShell, cwd);
  if (TabManager.activeTabId) {
    // 为本地会话创建文件抽屉（后端已支持本地文件操作 fallback）
    const sessionId = TabManager.getActiveSessionId();
    if (sessionId) {
      DrawerManager.create(sessionId, 'local');
    }
    await activateTab(TabManager.activeTabId);
    StatusBar.setConnection('connected', connectionLabelFor(sessionId));
  }
  _renderTabs();
}

/**
 * Boot the local meterm backend.
 *
 * Deliberately silent about the status bar while it does: the bar describes the
 * *displayed session* (user@host, latency, viewers) and at boot there is none, so
 * the old `setConnection('connected', 'Local')` here left the home view
 * advertising a live local connection before any session existed. Callers that go
 * on to open a session announce their own label straight away
 * (createNewSession(), handleSSHConnect(), the JumpServer handlers), and they all
 * await this first — so nothing is lost by staying quiet. Only a genuine boot
 * failure still talks to the bar, because nothing else would surface it.
 */
export async function ensureMeTermReady(): Promise<boolean> {
  if (metermReady && port > 0 && authToken) {
    return true;
  }
  try {
    const info = await waitForMeTerm(40, 300);
    setPort(info.port);
    setAuthToken(info.token);
    setMetermReady(true);
    return true;
  } catch (err) {
    setMetermReady(false);
    StatusBar.setError(`${t('statusStartFailed')}: ${String(err)}`);
    return false;
  }
}

export async function closeAllSessions(): Promise<void> {
  const terminalPanelEl = document.getElementById('terminal-panel') as HTMLDivElement;
  const tabIds = TabManager.tabs.map((tab) => tab.id);
  for (const tabId of tabIds) {
    await TabManager.closeTab(tabId);
  }
  SplitPaneManager.destroy(terminalPanelEl);
  showHomeView();
  _renderTabs();
  _renderToolbarActions();
}

export async function createNewWindowNearCurrent(): Promise<void> {
  try {
    const [x, y] = await invoke<[number, number]>('get_window_position');
    const size = await getCurrentWindow().innerSize();
    const factor = window.devicePixelRatio || 1;
    const logicalWidth = size.width / factor;
    await createWindowAtPosition(x + logicalWidth / 2, y + 28);
  } catch {
    await createWindowAtPosition(260, 120);
  }
}
