/**
 * ssh-handler.ts — SSH connection handler
 *
 * Extracted from main.ts init() closure.
 */

import { attachRemoteSession,isVisibleTab,releaseSession } from './session-manager';
import { TabManager,type Tab } from './tabs';
import { failedTarget,failures,failureReason,networkRecoveryHint,connecting } from './ssh-failure';
import { redactEvidence } from './ai-diagnosis';
import { TerminalRegistry } from './terminal';
import { DrawerManager } from './drawer';
import { AICapsuleManager } from './ai-capsule';
import { StatusBar } from './status-bar';
import { t } from './i18n';
import {
showSSHConnectingPlaceholder,removeSSHConnectingPlaceholder,
} from './overlays';
import { activateTab,showHomeView,setViewMode,hideHomeView,hideGalleryView } from './view-manager';
import { ensureMeTermReady } from './session-actions';
import { renderTabs } from './tab-renderer';
import { finishSSHSave,sshSaveFailureKey,type SSHSaveOptions,consumeLastAuthMethodUsed,addConnection,addRecentConnection,showAuthFailedDialog,type SSHConnectionConfig } from './ssh';
import { createSSHSessionForConfig } from './ssh-saved-session';
import { showToast } from './notify';
import { loadSettings } from './themes';
import { ServerInfoPanel } from './server-info-panel';
import { message } from '@tauri-apps/plugin-dialog';
import {
port,authToken,supportsConnectionWorkflow,settings,
} from './app-state';

async function saveAfterLogin(tab: Tab, config: SSHConnectionConfig, options?: SSHSaveOptions): Promise<void> {
  const report = (key: ReturnType<typeof sshSaveFailureKey> | 'sshRecentSaveFailed') => {
    if (TabManager.tabs.includes(tab)) showToast({ title: t('sshLoginSucceeded'), body: t(key), duration: 8000 });
  };
  try {
    addRecentConnection(config);
  } catch {
    report('sshRecentSaveFailed');
  }
  try {
    await addConnection(config);
  } catch (error) {
    report(sshSaveFailureKey(error));
    return;
  }
  if (options) {
    try {
      finishSSHSave(config, options);
    } catch {
      report('sshProfileSaveFailed');
    }
  }
}

export async function handleSSHConnect(config: SSHConnectionConfig, retryTab?: Tab, options?: SSHSaveOptions): Promise<void> {
  // If skipShellHook not explicitly set, use settings toggle.
  // Default OFF on Windows due to ConPTY/WebView2 freeze issue.
  if (config.skipShellHook === undefined) {
    config = { ...config, skipShellHook: !loadSettings().shellHookInjection };
  }
  const ready = await ensureMeTermReady();
  if (!ready) return;

  if (retryTab && (!TabManager.tabs.includes(retryTab) || !isVisibleTab(retryTab.id) || !failures.has(retryTab))) return;
  let sshTabId = '';
  try {
    // Create tab immediately with placeholder — don't wait for SSH connection
    const tab = retryTab ?? TabManager.addPendingTab(`${config.name || config.host} (SSH)`);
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

    connecting.delete(tab);
    if (!attachRemoteSession(sshTabId, placeholderSessionId, sessionId, config)) return;
    void saveAfterLogin(tab, config, options);
    if (isVisibleTab(sshTabId)) {
      await activateTab(sshTabId);
      if (isVisibleTab(sshTabId)) StatusBar.setConnection(tab.status, `${config.username}@${config.host}`);
    }
    renderTabs();
  } catch (err) {
    if (sshTabId && !TabManager.tabs.some(tab => tab.id === sshTabId)) return;
    const errStr = String(err);
    const isAuthFailure = config.authMethod === 'password' && config.name &&
      /^(?:Error: )?(?:SSH failed: )?(?:ssh_auth_failed|authentication failed)$/i.test(errStr.trim());

    // Auth failure for saved connection — offer password re-entry
    if (isAuthFailure && isVisibleTab(sshTabId)) {
      removeSSHConnectingPlaceholder();
      const newPassword = await showAuthFailedDialog(config);
      if (!TabManager.tabs.some(tab => tab.id === sshTabId)) return;
      if (newPassword) {
        // Use this password for one attempt. Only the success path above
        // persists it, together with the rest of the connection by registry ID.
        await TabManager.closeTab(sshTabId);
        renderTabs();
        // Retry with new password
        return handleSSHConnect({ ...config, password: newPassword }, undefined, options);
      }
    }

    const failed = TabManager.tabs.find(t => t.id === sshTabId);
    if (supportsConnectionWorkflow && failed
      && failed.sessionId === 'pending-' + sshTabId && !config.multiplexSftp
      && !/cancelled by user|canceled by user|用户取消/i.test(errStr)) {
      connecting.delete(failed);
      let details = errStr;
      for (const secret of [config.password, config.passphrase, config.proxyPassword, config.privateKey]) {
        if (secret) details = details.split(secret).join('[redacted]');
      }
      failures.set(failed, {
        target: failedTarget(config), reason: failureReason(errStr, settings.language === 'zh'),
        recoveryHint: networkRecoveryHint(errStr, settings.language === 'zh'),
        details: redactEvidence(details).slice(0, 2400),
      });
      failed.status = 'disconnected';
      failed.title = (config.name || config.host) + ' (SSH)';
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
