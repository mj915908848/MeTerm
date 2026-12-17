import { runNewConnectionAction } from './connection-sidebar';
import { handleConnectionClick } from './home-dashboard-left';
import { renderSidebarList } from './home-side';
import { icon } from './icons';
import { t } from './i18n';
import { TabManager } from './tabs';
import { TerminalRegistry } from './terminal';

let expanded = false;
let pane: HTMLElement | undefined;

export function renderHostNavigator(toolbar: HTMLElement, active: boolean): void {
  const main = document.getElementById('main-content');
  if (!main) return;
  if (!active) {
    pane?.remove();
    pane = undefined;
    return;
  }
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'toolbar-action-btn';
  toggle.title = t('connectionsWindowTitle');
  toggle.innerHTML = '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="3" width="17" height="14" rx="2"/><path d="M8 3v14"/></svg>';
  toolbar.append(toggle);
  const refresh = () => {
    toggle.classList.toggle('active', expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
    if (!expanded) {
      pane?.remove();
      pane = undefined;
      return;
    }
    if (!pane) {
      pane = document.createElement('aside');
      pane.className = 'terminal-hosts';
      main.prepend(pane);
    }
    const scroll = pane.querySelector('.home-side-list')?.scrollTop ?? 0;
    const title = document.createElement('strong');
    title.textContent = t('connectionLibrary');
    const list = document.createElement('div');
    list.className = 'home-side-list';
    const add = document.createElement('button');
    add.type = 'button';
    add.innerHTML = icon('plus');
    add.append(t('homeNewSSHSession'));
    add.onclick = () => runNewConnectionAction('ssh');
    pane.replaceChildren(title, list, add);
    const id = TabManager.getActiveSessionId();
    renderSidebarList(list, null, '', {
      refresh, getSelectedKey: () => null,
      isCurrent: item => !!item.sessions?.some(session => session.id === id),
      onSelect: handleConnectionClick,
      onRowClick: (item, mods) => {
        handleConnectionClick(item, undefined, mods.range);
        return false;
      },
    });
    list.scrollTop = scroll;
  };
  toggle.onclick = () => {
    expanded = !expanded;
    refresh();
    requestAnimationFrame(() => TerminalRegistry.resizeAll());
  };
  refresh();
}
