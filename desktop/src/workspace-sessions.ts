import { invoke } from '@tauri-apps/api/core';
import { confirm, message } from '@tauri-apps/plugin-dialog';
import { isMacPlatform, isWindowsPlatform, authToken, port, settings, sshConfigMap, jumpServerConfigMap } from './app-state';
import { knownShellType } from './ai-tools-core';
import { DrawerManager } from './drawer';
import { t, tf } from './i18n';
import { getAccounts, getAssets, loadJumpServerConfigs } from './jumpserver-api';
import { createBoundJumpServerSshSession, ensureJSAuthenticated, jumpSessionMetadata } from './jumpserver-handler';
import { showToast } from './notify';
import { ensureMeTermReady } from './session-actions';
import { createRemoteTerminal, releaseSession } from './session-manager';
import { generatePaneId } from './split-pane';
import { loadSavedConnections } from './ssh';
import { createSSHSessionForConfig } from './ssh-saved-session';
import { StatusBar } from './status-bar';
import { TabManager, type Tab } from './tabs';
import { TerminalRegistry } from './terminal';
import { activateTab, connectionLabelFor } from './view-manager';
import {
  asTabs, captureLayout, decodeWorkspace, directoryCommand, prepareTab, validDirectory,
  type Target, type Workspace,
} from './workspace-model';

export function snapshot(name: string): Workspace {
  const saved = loadSavedConnections();
  function target(id: string): Target {
    const mt = TerminalRegistry.get(id);
    if (!mt || mt.ended || id.startsWith('pending-')) throw new Error(t('wsNotReady'));
    const jump = jumpServerConfigMap.get(id);
    if (jump) {
      const { config, asset, account } = jump;
      return {
        kind: 'jump', name: config.name, host: config.sshHost, username: config.username,
        assetId: asset.id, address: asset.address, accountId: account.id, account: account.username,
      };
    }
    const { cwd, hookInjected } = mt.shellState;
    const info = sshConfigMap.get(id) ?? DrawerManager.getServerInfo(id);
    if (!info) return { kind: 'local', cwd: validDirectory(cwd) ? cwd : '' };
    const matches = saved.filter(c => c.host === info.host && c.username === info.username && c.port === info.port);
    const config = matches.find(c => c.name === sshConfigMap.get(id)?.name)
      ?? (matches.length === 1 ? matches[0] : null);
    if (!config) throw new Error(t('wsMissing') + ' · ' + info.host);
    return {
      kind: 'ssh', name: config.name, host: config.host, port: config.port, username: config.username,
      cwd: hookInjected && validDirectory(cwd) ? cwd : '',
    };
  }
  const tabs = TabManager.tabs.map(tab => captureLayout(tab.splitRoot, tab.focusedPaneId, target));
  const active = Math.max(0, TabManager.tabs.findIndex(tab => tab.id === TabManager.activeTabId));
  const result = decodeWorkspace(JSON.stringify({ version: 1, name, active, tabs }));
  if (!result) throw new Error(t('wsInvalid'));
  return result;
}

// Only the first verified prompt of a newly opened SSH terminal may change
// directory. Never send input to a login prompt, an Agent, or a busy shell.
function restoreDirectory(id: string, path: string): void {
  const mt = TerminalRegistry.get(id);
  if (!mt || !path) return;
  const stop = TerminalRegistry.onShellIdle(id, () => {
    stop();
    clearTimeout(timer);
    const state = mt.shellState;
    const command = directoryCommand(path, knownShellType(id));
    if (command && state.cwd !== path && state.hookInjected && state.phase === 'ready'
      && !state.lastUserInputAt && !state.lastCommand && !mt.ended && TerminalRegistry.get(id) === mt) {
      TerminalRegistry.sendCommand(id, command);
    }
  });
  const timer = setTimeout(stop, 15000);
}

interface Prepared {
  id: string;
  title: string;
  attach(tab: Tab): void;
}

async function connect(target: Target, directories: boolean): Promise<Prepared> {
  if (target.kind === 'local') {
    const raw = await invoke<string>('create_session', {
      shell: settings.defaultShell || null, cwd: target.cwd || null,
    });
    const { id } = JSON.parse(raw) as { id: string };
    return {
      id, title: t('statusLocal'),
      attach(tab) {
        TerminalRegistry.create(id, port, authToken,
          status => TabManager.updateStatus(tab.id, id, status),
          title => TabManager.updateTitle(tab.id, id, title));
        DrawerManager.create(id, 'local');
      },
    };
  }
  if (target.kind === 'ssh') {
    const saved = loadSavedConnections().find(c => c.name === target.name
      && c.host === target.host && c.port === target.port && c.username === target.username);
    if (!saved) throw new Error(t('wsMissing') + ' · ' + target.name);
    const config = { ...saved, skipShellHook: !settings.shellHookInjection };
    const id = await createSSHSessionForConfig(config, port, authToken);
    return {
      id, title: config.name + ' (SSH)',
      attach() {
        createRemoteTerminal(id, config);
        if (directories && !config.skipShellHook) restoreDirectory(id, target.cwd);
      },
    };
  }
  const config = loadJumpServerConfigs().find(c => c.name === target.name
    && c.sshHost === target.host && c.username === target.username);
  if (!config) throw new Error(t('wsMissing') + ' · ' + target.name);
  await invoke('set_proxy_mode', { mode: config.bypassProxy !== false ? 'direct' : 'system' });
  if (!(await ensureJSAuthenticated(config))) throw new Error(t('jsLoginRequired'));
  const result = await getAssets(config.baseUrl, { search: target.address, pageSize: 100 });
  const asset = result.assets?.find(a => a.id === target.assetId && a.address === target.address);
  if (!asset) throw new Error(t('wsMissing') + ' · ' + target.address);
  const accounts = await getAccounts(config.baseUrl, asset.id);
  const account = accounts.accounts?.find(a => a.id === target.accountId && a.username === target.account);
  if (!account) throw new Error(t('wsMissing') + ' · ' + target.account);
  const id = await createBoundJumpServerSshSession(config, asset, account);
  return {
    id, title: asset.name || asset.address,
    attach() { createRemoteTerminal(id, jumpSessionMetadata(config, asset, account), { config, asset, account }); },
  };
}

let restoring = false;

export async function restoreWorkspace(workspace: Workspace, directories: boolean): Promise<void> {
  if (restoring) return;
  restoring = true;
  try {
    // Keep the original tab numbers across retries. Once mounted, a tab is
    // never recreated, even if the user closes it while another host connects.
    workspace = asTabs(workspace);
    const pending = new Map(workspace.tabs.entries());
    const restored = new Map<number, Tab>();
    while (pending.size) {
      if (!(await ensureMeTermReady())) return;
      showToast({ title: workspace.name, body: t('wsOpening') });
      const errors: string[] = [];
      for (const [index, layout] of pending) {
        const sessions = new Map<string, Prepared>();
        try {
          const tab = await prepareTab(layout, generatePaneId, async target => {
            const session = await connect(target, directories);
            sessions.set(session.id, session);
            return session.id;
          }, tab => TabManager.mountWorkspaceTab(tab, leaf => {
            const session = sessions.get(leaf.sessionId)!;
            if (leaf.id === tab.focusedPaneId) tab.title = session.title;
            session.attach(tab);
          }), releaseSession);
          restored.set(index, tab);
          pending.delete(index);
        } catch (error) {
          errors.push('#' + (index + 1) + ' · ' + String(error).slice(0, 240));
        }
      }
      const selected = restored.get(workspace.active);
      const available = [...restored.values()].filter(tab => TabManager.tabs.includes(tab));
      const active = selected && available.includes(selected) ? selected : available[0];
      if (active && active.id !== TabManager.activeTabId) {
        TabManager.activate(active.id);
        await activateTab(active.id);
        StatusBar.setConnection(active.status, connectionLabelFor(TabManager.getActiveSessionId()));
      }
      if (!errors.length) return;
      const details = errors.join('\n');
      if (!isMacPlatform && !isWindowsPlatform) {
        await message(details, { title: t('wsFailed'), kind: 'warning' });
        return;
      }
      const retry = await confirm(details, {
        title: workspace.name + ' · ' + t('wsFailed'), kind: 'warning',
        okLabel: tf('wsRetryFailed', { count: pending.size }), cancelLabel: t('wsClose'),
      });
      if (!retry) return;
    }
  } finally {
    restoring = false;
  }
}
