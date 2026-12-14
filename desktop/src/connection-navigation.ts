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
    const zh = settings.language === 'zh';
    for (const [session, target] of sshConfigMap) {
      if (jumpServerConfigMap.has(session) || !sameConnection(config, target)) continue;
      const owner = TabManager.locateSession(session);
      const terminal = TerminalRegistry.get(session);
      if (!owner || !terminal || terminal.ended || !(terminal.transport?.connected || terminal.ws?.readyState === 1)) continue;
      const number = TabManager.tabs.indexOf(owner.tab) + 1;
      const pane = owner.tab.paneNumbers.get(owner.paneId);
      matches.push({
        id: session, order: visits.get(session) ?? 0,
        label: (zh ? '标签 ' : 'Tab ') + number + (getAllLeaves(owner.tab.splitRoot).length > 1
          ? (zh ? ' · 窗格 ' : ' · Pane ') + pane : ''),
        focus() {
          const current = TabManager.locateSession(session);
          if (!current || TerminalRegistry.get(session) !== terminal || terminal.ended) return;
          const currentConfig = sshConfigMap.get(session);
          if (!(terminal.transport?.connected || terminal.ws?.readyState === 1)
            || !currentConfig || jumpServerConfigMap.has(session) || !sameConnection(config, currentConfig)) return;
          current.tab.focusedPaneId = current.paneId;
          current.tab.title = terminal.shellTitle || terminal.title;
          current.tab.status = 'connected';
          TabManager.activate(current.tab.id);
          void activateTab(current.tab.id);
          renderTabs();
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
