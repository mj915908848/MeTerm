import { settings } from './app-state';
import { liveDashboardPanes } from './connection-navigation';
import { collectAllConnections, renderStartLists } from './home-dashboard-left';
import { t } from './i18n';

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

export function createOverview(scroll: HTMLElement): () => void {
  scroll.classList.add('home-overview');
  const zh = settings.language === 'zh';
  const stats = document.createElement('div');
  stats.className = 'home-stats';
  scroll.appendChild(stats);
  const sessions = section(scroll, 'home-live', zh ? '在线会话' : 'Live sessions');
  sessions.className = 'home-fav-grid';
  section(scroll, 'home-favorites', zh ? '收藏' : 'Favorites');
  section(scroll, 'home-recent-activity', t('homeRecentActivity'));

  return () => {
    if (!scroll.isConnected) return;
    const saved = collectAllConnections();
    const panes = liveDashboardPanes();
    renderStartLists('', saved);
    sessions.replaceChildren(...panes.map(pane => card(pane.name, pane.label, pane.focus)));

    const labels = zh ? ['已保存连接', '在线会话'] : ['Saved connections', 'Live sessions'];
    stats.replaceChildren(...[saved.length, panes.length].map((value, index) => {
      const stat = document.createElement('span');
      const number = document.createElement('strong');
      number.textContent = String(value);
      stat.append(number, labels[index]);
      return stat;
    }));
  };
}
