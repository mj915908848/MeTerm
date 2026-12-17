import { invoke } from '@tauri-apps/api/core';
import { TabManager } from './tabs';
import { TerminalRegistry } from './terminal';
import { DrawerManager } from './drawer';
import { AICapsuleManager } from './ai-capsule';
import { findLeafBySessionId } from './split-pane';
import type { SSHConnectionConfig } from './ssh';
import {
  port, authToken, sshConfigMap, sessionProgressMap,
  isHomeView, isGalleryView,
} from './app-state';
import {
  pendingMasterRequests, reclaimSessionIds, removeKickedOverlay, removeReconnectOverlay,
  syncReclaimOverlayForActiveTab, syncMasterApprovalForActiveTab, showReconnectOverlay,
} from './overlays';
import { installSession, sessionCallbacks } from './session-lifecycle';


export function isVisibleTab(tabId: string): boolean {
  return TabManager.activeTabId === tabId && !isHomeView && !isGalleryView;
}

// Only for closed or superseded sessions. A window transfer merely detaches
// the terminal and must never delete the native session.
export function releaseSession(id: string): void {
  if (id.startsWith('pending-')) return;
  const pending = pendingMasterRequests.get(id);
  if (pending) clearTimeout(pending.timerId);
  if (pendingMasterRequests.delete(id)) syncMasterApprovalForActiveTab();
  if (reclaimSessionIds.delete(id)) syncReclaimOverlayForActiveTab();
  sessionProgressMap.delete(id);
  sshConfigMap.delete(id);
  for (const cleanup of [
    removeKickedOverlay, removeReconnectOverlay,
    () => DrawerManager.destroy(id), () => AICapsuleManager.destroy(id),
    () => TerminalRegistry.destroy(id),
  ]) {
    try { cleanup(id); } catch (error) { console.warn('Session cleanup failed', error); }
  }
  void invoke('delete_session', { sessionId: id }).catch(error => console.warn('Session deletion failed', error));
}

export function createRemoteTerminal(
  id: string, config: SSHConnectionConfig,
) {
  sshConfigMap.set(id, config);
  const callbacks = sessionCallbacks(
    () => {
      const owner = TabManager.locateSession(id);
      return owner && { tabId: owner.tab.id, focused: owner.paneId === owner.tab.focusedPaneId };
    },
    (tabId, status) => TabManager.updateStatus(tabId, id, status),
    (tabId, title) => { TabManager.updateTitle(tabId, id, title); },
    tabId => {
      if (!sshConfigMap.has(id)) return;
      if (reclaimSessionIds.delete(id)) syncReclaimOverlayForActiveTab();
      showReconnectOverlay(id, tabId);
    },
  );
  const terminal = TerminalRegistry.create(id, port, authToken, callbacks.status, callbacks.title);
  DrawerManager.create(id, 'ssh');
  DrawerManager.updateServerInfo(id, { host: config.host, username: config.username, port: config.port });
  return terminal;
}

export function attachRemoteSession(
  tabId: string, expected: string, id: string, config: SSHConnectionConfig,
): boolean {
  const tab = TabManager.tabs.find(t => t.id === tabId);
  const leaf = tab && findLeafBySessionId(tab.splitRoot, expected);
  const installed = installSession(leaf, expected, id, () => {
    const history = expected.startsWith('pending-') ? null : TerminalRegistry.serializeBuffer(expected);
    const terminal = createRemoteTerminal(id, config);
    if (history) terminal.terminal.write(history);
  }, releaseSession);
  if (installed) TabManager.notify();
  return installed;
}
