/**
 * ssh-handler.ts — SSH connection handler
 *
 * Extracted from main.ts init() closure.
 */

import { attachRemoteSession, isVisibleTab, releaseSession } from './session-manager';
import { TabManager, type Tab } from './tabs';
import { failedTarget, failures, failureReason, connecting } from './ssh-failure';
import { redactEvidence } from './ai-diagnosis';
import { TerminalRegistry } from './terminal';
import { DrawerManager } from './drawer';
import { AICapsuleManager } from './ai-capsule';
import { SplitPaneManager } from './split-pane';
import { StatusBar } from './status-bar';
import { t } from './i18n';
import {
  showSSHConnectingPlaceholder, removeSSHConnectingPlaceholder,
} from './overlays';
import { activateTab, showHomeView, setViewMode, hideHomeView, hideGalleryView } from './view-manager';
import { ensureMeTermReady } from './session-actions';
import { renderTabs } from './tab-renderer';
import { consumeLastAuthMethodUsed, addConnection, addRecentConnection, showAuthFailedDialog, updateSavedPassword, type SSHConnectionConfig } from './ssh';
import { createSSHSessionForConfig } from './ssh-saved-session';
import { showToast } from './notify';
import { loadSettings } from './themes';
import { ServerInfoPanel } from './server-info-panel';
import { message } from '@tauri-apps/plugin-dialog';
import {
  port, authToken, supportsConnectionWorkflow, settings,
} from './app-state';

export async function handleSSHConnect(config: SSHConnectionConfig, retryTab?: Tab): Promise<void> {
  // If skipShellHook not explicitly set (e.g. JumpServer), use settings toggle.
  // Default OFF on Windows due to ConPTY/WebView2 freeze issue.
  if (config.skipShellHook === undefined) {
    config = { ...config, skipShellHook: !loadSettings().shellHookInjection };
  }
  const terminalPanelEl = document.getElementById('terminal-panel') as HTMLDivElement;
  const ready = await ensureMeTermReady();
  if (!ready) return;

  if (retryTab && (!TabManager.tabs.includes(retryTab) || !isVisibleTab(retryTab.id) || !failures.has(retryTab))) return;
  let sshTabId = '';
  try {
    // Create tab immediately with placeholder — don't wait for SSH connection
    const tab = retryTab ?? TabManager.addPendingTab('ssh', `${config.name || config.host} (SSH)`);
    if (retryTab) {
      failures.delete(tab);
      tab.status = 'connecting';
      tab.title = (config.name || config.host) + ' (SSH)';
      removeSSHConnectingPlaceholder();
      TabManager.notify();
    }
    if (supportsConnectionWorkflow && !config.multiplexSftp) connecting.set(tab, failedTarget(config));
    sshTabId = tab.id;
    const placeholderSessionId = `pending-${sshTabId}`;
    StatusBar.setConnection('connecting', `${config.username}@${config.host}`);
    renderTabs();

    // Show connecting placeholder in terminal panel
    setViewMode('terminal');
    hideHomeView();
    hideGalleryView();
    ServerInfoPanel.syncToActiveSession();
    SplitPaneManager.destroy(terminalPanelEl);
    TerminalRegistry.hideAll();
    DrawerManager.hideAll();
    AICapsuleManager.hideAll();
    showSSHConnectingPlaceholder(config);

    // SSH connection happens in the background while tab is already visible
    const sessionId = await createSSHSessionForConfig(config, port, authToken);

    // Surface auto-detected auth path (ssh-agent / default identity)
    // so the user knows leaving the path empty actually worked.
    const usedAuth = consumeLastAuthMethodUsed();
    if (!TabManager.tabs.includes(tab)) {
      releaseSession(sessionId);
      return;
    }
    if (usedAuth === 'agent') {
      showToast({ title: t('sshAuthUsedAgentTitle'), body: t('sshAuthUsedAgentBody'), duration: 4000 });
    } else if (usedAuth === 'key_default') {
      showToast({ title: t('sshAuthUsedDefaultTitle'), body: t('sshAuthUsedDefaultBody'), duration: 4000 });
    }

    // Save only after the complete secret bundle reaches Keychain. A storage
    // failure must not tear down the already-established SSH session.
    try {
      await addConnection(config);
      addRecentConnection(config);
    } catch (error) {
      console.warn('[ssh] Connection established but credentials were not saved:', error);
    }

    connecting.delete(tab);
    if (!attachRemoteSession(sshTabId, placeholderSessionId, sessionId, config)) return;
    if (isVisibleTab(sshTabId)) {
      await activateTab(sshTabId);
      if (isVisibleTab(sshTabId)) StatusBar.setConnection(tab.status, `${config.username}@${config.host}`);
    }
    renderTabs();
  } catch (err) {
    if (sshTabId && !TabManager.tabs.some(tab => tab.id === sshTabId)) return;
    const errStr = String(err);
    const isAuthFailure = config.authMethod === 'password' && config.name &&
      /unable to authenticate|permission denied|auth/i.test(errStr);

    // Auth failure for saved connection — offer password re-entry
    if (isAuthFailure && isVisibleTab(sshTabId)) {
      removeSSHConnectingPlaceholder();
      const newPassword = await showAuthFailedDialog(config);
      if (!TabManager.tabs.some(tab => tab.id === sshTabId)) return;
      if (newPassword) {
        // Update saved password when possible, but keep the user-entered value
        // in memory for this retry if Keychain is temporarily unavailable.
        try {
          await updateSavedPassword(config.name, newPassword);
        } catch (storeError) {
          console.warn('[ssh] Failed to update saved password in Keychain:', storeError);
        }
        if (!TabManager.tabs.some(tab => tab.id === sshTabId)) return;
        await TabManager.closeTab(sshTabId);
        renderTabs();
        // Retry with new password
        return handleSSHConnect({ ...config, password: newPassword });
      }
    }

    const failed = TabManager.tabs.find(t => t.id === sshTabId);
    if (supportsConnectionWorkflow && failed?.splitRoot.type === 'leaf'
      && failed.splitRoot.sessionId === 'pending-' + sshTabId && !config.multiplexSftp
      && !/cancelled by user|canceled by user|用户取消/i.test(errStr)) {
      connecting.delete(failed);
      let details = errStr;
      for (const secret of [config.password, config.passphrase, config.proxyPassword, config.privateKey]) {
        if (secret) details = details.split(secret).join('[redacted]');
      }
      failures.set(failed, {
        target: failedTarget(config), reason: failureReason(errStr, settings.language === 'zh'),
        details: redactEvidence(details).slice(0, 2400),
      });
      failed.status = 'disconnected';
      failed.title = '⚠ ' + (config.name || config.host) + ' (SSH)';
      TabManager.notify();
      if (isVisibleTab(failed.id)) await activateTab(failed.id);
      return;
    }

    // A background connection must not remove another tab's placeholder.
    const visible = isVisibleTab(sshTabId);
    if (visible) removeSSHConnectingPlaceholder();
    await TabManager.closeTab(sshTabId);
    renderTabs();
    if (!visible && sshTabId) return;
    if (TabManager.activeTabId) await activateTab(TabManager.activeTabId);
    else showHomeView();
    StatusBar.setError(`${t('sshFailed')}: ${errStr}`);

    // Show system dialog for connection-level errors (timeout, unreachable, refused)
    if (/timed out|unreachable|refused|network|TCP connect/i.test(errStr)) {
      await message(`${config.host}:${config.port}\n\n${errStr}`, {
        title: t('sshFailed'),
        kind: 'error',
      });
    }
  }
}
