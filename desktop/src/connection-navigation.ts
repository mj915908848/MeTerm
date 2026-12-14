import { connecting, failures } from './ssh-failure';
import { sshConfigMap, jumpServerConfigMap, settings, supportsConnectionWorkflow } from './app-state';
import { sameConnection } from './connection-identity';
import { setSessionLookup, type OpenSession } from './home-dashboard-left';
import { TabManager } from './tabs';
import { TerminalRegistry } from './terminal';
import { activateTab } from './view-manager';
import { renderTabs } from './tab-renderer';
import { getAllLeaves } from './split-pane';

export function installConnectionNavigation(): void {
  if (!supportsConnectionWorkflow) return;
  const visits = new Map<string, number>();
  let order = 0;
  const remember = () => {
    const active = TabManager.getActiveSessionId();
    if (active) visits.set(active, ++order);
    for (const id of visits.keys()) if (!sshConfigMap.has(id)) visits.delete(id);
  };
  TabManager.subscribe(remember);
  document.addEventListener('split-pane-focus-changed', () => queueMicrotask(remember));
  setSessionLookup(config => {
    const matches: OpenSession[] = [];
    for (const [session, target] of sshConfigMap) {
      if (jumpServerConfigMap.has(session) || !sameConnection(config, target)) continue;
      const pane = livePane(session);
      if (!pane) continue;
      matches.push({
        id: session, order: visits.get(session) ?? 0, label: pane.label,
        focus() {
          const currentConfig = sshConfigMap.get(session);
          if (currentConfig && !jumpServerConfigMap.has(session) && sameConnection(config, currentConfig)) pane.focus();
        },
      });
    }
    return matches.sort((a, b) => b.order - a.order);
  }, config => {
    const tabs = TabManager.tabs;
    // Prefer an in-flight connection over an older failure.
    for (const status of ['connecting', 'failed'] as const) {
      for (let i = tabs.length - 1; i >= 0; i--) {
        const tab = tabs[i];
        const target = status === 'connecting' ? connecting.get(tab) : failures.get(tab)?.target;
        if (!target || !sameConnection(config, target)) continue;
        const label = settings.language === 'zh'
          ? (status === 'connecting' ? '连接中' : '连接失败')
          : (status === 'connecting' ? 'Connecting' : 'Failed');
        return { status, label, focus() {
          if (!TabManager.tabs.includes(tab) || (connecting.get(tab) ?? failures.get(tab)?.target) !== target) return;
          TabManager.activate(tab.id);
          void activateTab(tab.id);
        } };
      }
    }
  });
}

// Use the live transport, never the tab's status (it reflects only the focused pane).
function livePane(session: string) {
  const owner = TabManager.locateSession(session);
  const terminal = TerminalRegistry.get(session);
  const connected = () => terminal && !terminal.ended && (terminal.transport?.connected || terminal.ws?.readyState === 1);
  if (!owner || !terminal || !connected()) return;
  const zh = settings.language === 'zh';
  const number = TabManager.tabs.indexOf(owner.tab) + 1;
  const pane = owner.tab.paneNumbers.get(owner.paneId);
  return {
    name: jumpServerConfigMap.get(session)?.asset.name || sshConfigMap.get(session)?.name || terminal.title || owner.tab.title,
    label: (zh ? '标签 ' : 'Tab ') + number + (getAllLeaves(owner.tab.splitRoot).length > 1
      ? (zh ? ' · 窗格 ' : ' · Pane ') + pane : ''),
    focus() {
      const current = TabManager.locateSession(session);
      if (!current || TerminalRegistry.get(session) !== terminal || !connected()) return;
      current.tab.focusedPaneId = current.paneId;
      current.tab.title = terminal.shellTitle || terminal.title;
      current.tab.status = 'connected';
      TabManager.activate(current.tab.id);
      void activateTab(current.tab.id);
      renderTabs();
    },
  };
}

export function liveDashboardPanes() {
  return TabManager.tabs.flatMap(tab => getAllLeaves(tab.splitRoot).flatMap(leaf => livePane(leaf.sessionId) ?? []));
}
