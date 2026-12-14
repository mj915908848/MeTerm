import { settings, supportsConnectionWorkflow } from './app-state';
import { liveDashboardPanes } from './connection-navigation';
import { collectAllConnections, renderStartLists } from './home-dashboard-left';
import { t } from './i18n';
import { showToast } from './notify';
import { decodeWorkspace, targets } from './workspace-model';
import { restoreWorkspace } from './workspace-sessions';
import { openWorkspaces, workspacePrefix } from './workspaces';

function section(scroll: HTMLElement, id: string, title: string): HTMLElement {
  const group = document.createElement('details');
  group.className = 'home-module';
  const key = 'meterm-collapsed-' + id;
  group.open = true;
  try { group.open = localStorage.getItem(key) !== '1'; } catch { /* Storage unavailable */ }
  let previous = group.open;
  group.ontoggle = () => {
    if (previous === group.open) return;
    previous = group.open;
    try {
      if (group.open) localStorage.removeItem(key);
      else localStorage.setItem(key, '1');
    } catch { /* The toggle still works in this window. */ }
  };
  const label = document.createElement('summary');
  label.textContent = title;
  const content = document.createElement('div');
  content.id = id;
  group.append(label, content);
  scroll.appendChild(group);
  return content;
}

function card(name: string, detail: string, action: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'home-fav-card home-overview-card';
  button.title = name + ' · ' + detail;
  button.onclick = action;
  const title = document.createElement('span');
  title.className = 'home-fav-name';
  title.textContent = name;
  const subtitle = document.createElement('span');
  subtitle.className = 'home-fav-detail';
  subtitle.textContent = detail;
  button.append(title, subtitle);
  return button;
}

function readWorkspace(key: string) {
  const item = decodeWorkspace(localStorage.getItem(key) ?? '');
  return item && workspacePrefix + item.name === key ? item : null;
}

async function openSaved(key: string) {
  try {
    const item = readWorkspace(key);
    if (!item) throw new Error(t('wsInvalid'));
    await restoreWorkspace(item, false);
  } catch (error) {
    showToast({ title: t('wsFailed'), body: String(error) });
  }
}

export function createOverview(scroll: HTMLElement): () => void {
  scroll.classList.add('home-overview');
  const zh = settings.language === 'zh';
  const stats = document.createElement('div');
  stats.className = 'home-stats';
  scroll.appendChild(stats);
  const sessions = section(scroll, 'home-live', zh ? '在线会话' : 'Live sessions');
  sessions.className = 'home-fav-grid';
  section(scroll, 'home-favorites', zh ? '收藏' : 'Favorites');
  const spaces = section(scroll, 'home-workspaces', t('wsTitle'));
  section(scroll, 'home-recent-activity', t('homeRecentActivity'));

  return () => {
    if (!scroll.isConnected) return;
    const saved = collectAllConnections();
    const panes = liveDashboardPanes();
    renderStartLists('', saved);
    sessions.replaceChildren(...panes.map(pane => card(pane.name, pane.label, pane.focus)));

    const grid = document.createElement('div');
    grid.className = 'home-fav-grid';
    try {
      for (const key of Object.keys(localStorage).filter(k => k.startsWith(workspacePrefix)).sort()) {
        const item = readWorkspace(key);
        if (!item) continue;
        const detail = item.tabs.length + ' ' + t('wsTabs') + ' · ' + item.tabs.flatMap(targets).length + ' ' + t('wsPanes');
        const btn = card(item.name, detail, () => void openSaved(key));
        btn.title = t('wsOpen') + ' · ' + btn.title;
        grid.appendChild(btn);
      }
    } catch (error) {
      grid.textContent = String(error);
    }
    const count = grid.childElementCount;
    if (!count && !grid.textContent) grid.textContent = t('wsEmpty');
    const manage = document.createElement('button');
    manage.type = 'button';
    manage.className = 'home-manage-spaces';
    manage.textContent = zh ? '管理工作区' : 'Manage workspaces';
    manage.onclick = openWorkspaces;
    spaces.replaceChildren(grid, manage);

    const labels = zh ? ['已保存连接', '在线窗格', '工作区'] : ['Saved connections', 'Live panes', 'Workspaces'];
    stats.replaceChildren(...[saved.length, panes.length, count].map((value, index) => {
      const stat = document.createElement('span');
      const number = document.createElement('strong');
      number.textContent = String(value);
      stat.append(number, labels[index]);
      return stat;
    }));
  };
}

// Registered once per window. The start content is detached while editing a host.
export function setupOverviewSync(refresh: () => void): void {
  if (!supportsConnectionWorkflow) return;
  const update = () => { if (document.getElementById('home-workspaces')) refresh(); };
  document.addEventListener('workspaces-changed', update);
  window.addEventListener('storage', event => {
    if (event.key === null || event.key.startsWith(workspacePrefix)) update();
  });
}
