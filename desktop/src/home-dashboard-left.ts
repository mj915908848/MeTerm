/**
 * Home Dashboard — shared connection pieces: collecting and filtering saved
 * connections, the start content's favourites and recent lists, connecting, the row and group
 * menus, deleting, and the group modal. The saved-connection manager itself
 * (list + detail panel) is home-connection-manager.ts.
 */
import { showGroupSortMenu } from './group-sort-menu';
import { settings, supportsConnectionWorkflow } from './app-state';
import { t } from './i18n';
import { icon } from './icons';
import { showToast } from './notify';
import { isPinned } from './connection-pins';
import { appendSshConnectionMenuItems } from './development-credential-recovery-ui';
import {
  type SSHConnectionConfig,
  loadSavedConnections,
  loadRecentConnections,
  removeRecentConnection,
  showSSHModal,
  removeConnection as removeSSHConnection,
  getSSHConnectHandler,
} from './ssh';
import {
  type JumpServerConfig,
  loadJumpServerConfigs,
  removeJumpServerConfig,
} from './jumpserver-api';
import {
  loadGroupOrder,
  loadGroupMap,
  visibleGroupName,
  getConnectionGroup,
  sshKey,
  jumpserverKey,
  renameGroup,
  isReservedGroupName,
  deleteGroup,
  assignConnectionsToGroup,
  removeConnectionGroup,
  loadGroupColors,
  setGroupColor,
  removeGroupColor,
  loadGroupCollapsed,
  toggleGroupCollapsed,
  duplicateGroup,
  type JSAssetHistoryEntry,
} from './connection-groups';

// ─── Types ───

export interface OpenSession { id: string; label: string; order: number; focus(): void }
let sessionsFor: (config: SSHConnectionConfig) => OpenSession[] = () => [];
type Attempt = { status: 'connecting' | 'failed'; label: string; focus(): void };
let attemptFor: (config: SSHConnectionConfig) => Attempt | undefined = () => undefined;
export function setSessionLookup(lookup: typeof sessionsFor, attempt: typeof attemptFor): void {
  sessionsFor = lookup;
  attemptFor = attempt;
}

export interface ConnectionItem {
  sessions?: OpenSession[];
  attempt?: Attempt;
  type: 'ssh' | 'jumpserver';
  key: string;
  name: string;
  detail: string;
  raw: SSHConnectionConfig | JumpServerConfig;
}

const GROUP_COLORS = ['#3b82f6', '#22c55e', '#eab308', '#ef4444', '#a855f7', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#78716c'];

// ─── Collect & filter ───

export function collectAllConnections(): ConnectionItem[] {
  const items: ConnectionItem[] = [];
  for (const c of loadSavedConnections()) {
    items.push({ type: 'ssh', sessions: sessionsFor(c), attempt: attemptFor(c), key: sshKey(c.name), name: c.name || c.host, detail: `${c.username}@${c.host}:${c.port}`, raw: c });
  }
  for (const j of loadJumpServerConfigs()) {
    items.push({ type: 'jumpserver', key: jumpserverKey(j.name), name: j.name, detail: `${j.username}@${j.sshHost}:${j.sshPort}`, raw: j });
  }
  return items;
}

export function filterConnections(items: ConnectionItem[], query: string): ConnectionItem[] {
  if (!query) return items;
  const q = query.toLowerCase();
  if (supportsConnectionWorkflow) {
    const groups = loadGroupMap();
    const terms = q.trim().split(/\s+/);
    return items.filter(i => {
      const group = (visibleGroupName(groups[i.key]) ?? '').toLowerCase();
      const text = [i.name, i.detail, group].join(' ').toLowerCase();
      return terms.every(term => {
        if (term === 'status:failed' || term === 'status:connecting') return 'status:' + i.attempt?.status === term;
        if (term === 'status:connected') return !!i.sessions?.length;
        if (term.startsWith('group:')) return group.includes(term.slice(6));
        if (term.startsWith('user:')) return i.raw.username.toLowerCase().includes(term.slice(5));
        return text.includes(term);
      });
    });
  }
  return items.filter((i) => i.name.toLowerCase().includes(q) || i.detail.toLowerCase().includes(q));
}

// ─── Start content (home view): favourites and recent ───

/**
 * Edit a connection shown in the start content. The home page's connection
 * manager installs one so an SSH edit opens its form in the right pane; without
 * it the usual dialog opens.
 */
let startEditDelegate: ((item: ConnectionItem) => void) | null = null;
export function setStartEditDelegate(fn: ((item: ConnectionItem) => void) | null): void {
  startEditDelegate = fn;
}
const editFromStart = (item: ConnectionItem): void => {
  if (startEditDelegate) startEditDelegate(item);
  else editConnection(item);
};

const EDIT_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="M13.5 6.5l4 4"/></svg>';
const REMOVE_SVG = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

function smallIconButton(cls: string, svg: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.innerHTML = svg;
  b.onclick = (event) => {
    event.stopPropagation();
    onClick();
  };
  return b;
}

/**
 * The home page's start content below the search row: favourite connections as
 * cards, then recently used connections as rows. Both fill elements by id, so
 * they only render while the start content is attached. Either section with
 * nothing in it stays empty, and `:empty` takes it out of the column.
 */
export function renderStartLists(query: string = '', items = collectAllConnections()): void {
  renderFavorites(query, items);
  renderRecentList(query, items);
}

function showSessionState(container: HTMLElement, item: ConnectionItem): void {
  if (!supportsConnectionWorkflow || item.type !== 'ssh') return;
  const state = document.createElement('span');
  const online = !!item.sessions?.length;
  state.className = 'home-session-state ' + (online ? 'online' : item.attempt?.status ?? '');
  const zh = settings.language === 'zh';
  state.textContent = online ? (zh ? '已连接' : 'Connected') : item.attempt?.label ?? (zh ? '未连接' : 'Not connected');
  container.appendChild(state);
}

function renderFavorites(query: string, connections: ConnectionItem[]): void {
  const section = document.getElementById('home-favorites');
  if (!section) return;
  section.innerHTML = '';
  const map = loadGroupMap();
  const items = filterConnections(connections.filter((i) => isPinned(i.key)), query);
  if (items.length === 0) return;

  if (!supportsConnectionWorkflow) {
    const title = document.createElement('div');
    title.className = 'home-dash-section-title';
    title.textContent = settings?.language === 'zh' ? '收藏' : 'Favorites';
    section.appendChild(title);
  }

  const grid = document.createElement('div');
  grid.className = 'home-fav-grid';
  for (const item of items) {
    const card = document.createElement('div');
    card.className = `home-fav-card home-fav-${item.type}`;
    card.title = `${item.name} — ${item.detail}`;
    const group = visibleGroupName(map[item.key]) ?? '';
    card.innerHTML = `<div class="home-fav-top"><span class="home-fav-icon">${icon(item.type === 'jumpserver' ? 'jumpserver' : 'ssh')}</span>`
      + `<span class="home-fav-name">${escapeHtml(item.name)}</span>`
      + `<span class="home-fav-group">${escapeHtml(group)}</span></div>`
      + `<div class="home-fav-detail">${escapeHtml(item.detail)}</div>`;
    showSessionState(card, item);
    card.appendChild(smallIconButton('home-start-edit', EDIT_SVG, t('homeEditConnection'), () => editFromStart(item)));
    // Click connects straight away, like the recent rows below.
    card.onclick = e => handleConnectionClick(item, card, e?.shiftKey);
    grid.appendChild(card);
  }
  section.appendChild(grid);
}

function renderRecentList(query: string, connections = collectAllConnections()): void {
  const section = document.getElementById('home-recent-activity');
  if (!section) return;
  section.innerHTML = '';

  const saved = new Map(connections.map((i) => [i.key, i]));
  const recentItems: ConnectionItem[] = [];
  for (const c of loadRecentConnections()) {
    recentItems.push({
      type: 'ssh',
      sessions: sessionsFor(c), attempt: attemptFor(c),
      key: sshKey(c.name),
      name: c.name || c.host,
      detail: `${c.username}@${c.host}${c.port && c.port !== 22 ? `:${c.port}` : ''}`,
      raw: c,
    });
  }

  const items = filterConnections(recentItems, query);
  if (items.length === 0) return;

  if (!supportsConnectionWorkflow) {
    const title = document.createElement('div');
    title.className = 'home-dash-section-title';
    title.textContent = t('homeRecentActivity');
    section.appendChild(title);
  }

  const list = document.createElement('div');
  list.className = 'home-recent-list';

  for (const item of items) {
    const row = document.createElement('div');
    row.className = `home-recent-row home-recent-${item.type}`;
    row.title = `${item.name} — ${item.detail}`;
    row.innerHTML = `<span class="home-recent-icon">${icon('ssh')}</span>`
      + `<span class="home-recent-name">${escapeHtml(item.name)}</span>`
      + `<span class="home-recent-detail">${escapeHtml(item.detail)}</span>`;

    const actions = document.createElement('span');
    actions.className = 'home-recent-actions';
    showSessionState(row, item);
    // Only a connection that is still saved can be edited; a recent entry may
    // outlive it.
    const savedItem = saved.get(item.key);
    if (savedItem) {
      actions.appendChild(smallIconButton('home-start-edit', EDIT_SVG, t('homeEditConnection'), () => editFromStart(savedItem)));
    }
    actions.appendChild(smallIconButton('home-recent-del', REMOVE_SVG, t('homeRecentRemove'), () => {
      const c = item.raw as SSHConnectionConfig;
      removeRecentConnection(c.host, c.port ?? 22, c.username);
      renderRecentList(query);
    }));
    row.appendChild(actions);

    // Click connects straight away, exactly like a connection-list row.
    row.onclick = e => handleConnectionClick(item, row, e?.shiftKey);
    list.appendChild(row);
  }

  section.appendChild(list);
}

/** A short menu of actions under a button, such as the manager's "+" and "⋯". */
export function showActionMenu(
  anchorEl: HTMLElement,
  entries: { label: string; onPick: () => void; danger?: boolean }[],
): void {
  removeContextMenu();
  const menu = document.createElement('div');
  menu.className = 'home-card-menu';
  menu.setAttribute('role', 'menu');
  for (const entry of entries) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `home-card-menu-item${entry.danger ? ' danger' : ''}`;
    item.setAttribute('role', 'menuitem');
    item.textContent = entry.label;
    item.onclick = () => { menu.remove(); entry.onPick(); };
    menu.appendChild(item);
  }
  const rect = anchorEl.getBoundingClientRect();
  menu.style.left = `${rect.left}px`;
  menu.style.top = `${rect.bottom + 4}px`;
  document.body.appendChild(menu);
  clampMenu(menu);
  autoCloseMenu(menu);
}

// ─── Asset history row (JumpServer) ───

export function createAssetHistoryRow(entry: JSAssetHistoryEntry, config: JumpServerConfig): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'home-dash-conn-row home-dash-conn-jumpserver home-dash-asset-row';
  row.innerHTML = `<span class="home-dash-asset-indent">↳</span><span class="home-dash-conn-name">${escapeHtml(entry.assetName)}</span><span class="home-dash-conn-detail">${escapeHtml(entry.accountUsername)}@${escapeHtml(entry.assetAddress)}</span><span class="home-dash-asset-count">${entry.count}×</span>`;
  row.title = `${entry.assetName} (${entry.accountUsername}@${entry.assetAddress}) — ${entry.count} connections`;
  row.onclick = () => {
    (async () => {
      const { connectToAsset } = await import('./jumpserver-handler');
      const asset = { id: entry.assetId, name: entry.assetName, address: entry.assetAddress, platform: { id: 0, name: '' }, is_active: true };
      const account = { id: entry.accountId, name: entry.accountUsername, username: entry.accountUsername, has_secret: true, privileged: false };
      connectToAsset(config, asset, account);
    })();
  };
  return row;
}

// ─── Connection click handler ───

export function handleConnectionClick(item: ConnectionItem, anchor?: HTMLElement, forceNew = false): void {
  if (item.type === 'ssh') {
    if (!forceNew) {
      const existing = sessionsFor(item.raw as SSHConnectionConfig)[0];
      if (existing) { existing.focus(); return; }
      const pending = attemptFor(item.raw as SSHConnectionConfig);
      if (pending?.status === 'connecting') { pending.focus(); return; }
    }
    const handler = getSSHConnectHandler();
    if (handler) {
      try {
        // handler is async (returns Promise<void>) — catch rejections
        Promise.resolve(handler(item.raw as SSHConnectionConfig))
          .catch((err) => console.error('[SSH connect error]', err));
      } catch (err) {
        console.error('[SSH connect error]', err);
      }
    }
  } else if (item.type === 'jumpserver') {
    const config = item.raw as JumpServerConfig;
    (async () => {
      try {
        const { handleJumpServerConnect } = await import('./jumpserver-handler');
        handleJumpServerConnect(config);
      } catch (err) {
        console.error('[JumpServer connect error]', err);
      }
    })();
  }
}

// ─── Context menus ───

/**
 * Group management menu: collapse, rename, colour, duplicate, delete.
 *
 * Shared with the connections drawer, which renders the same group headers — a
 * group you can create in the drawer has to be renameable and deletable there
 * too, or the feature is a dead end.
 */
export function showGroupContextMenu(event: MouseEvent, groupName: string, refreshView: () => void): void {
  removeContextMenu();
  const menu = document.createElement('div');
  menu.className = 'home-card-menu';
  menu.style.left = `${event.clientX}px`;
  menu.style.top = `${event.clientY}px`;

  const collapsedSet = loadGroupCollapsed();
  const isCollapsed = collapsedSet.has(groupName);

  const collapseItem = document.createElement('button');
  collapseItem.className = 'home-card-menu-item';
  collapseItem.textContent = isCollapsed ? t('homeGroupExpand') : t('homeGroupCollapse');
  collapseItem.onclick = () => {
    menu.remove();
    toggleGroupCollapsed(groupName);
    refreshView();
  };
  menu.appendChild(collapseItem);

  const renameItem = document.createElement('button');
  renameItem.className = 'home-card-menu-item';
  renameItem.textContent = t('homeGroupRename');
  renameItem.onclick = () => {
    menu.remove();
    showGroupModal(groupName, loadGroupColors()[groupName] || '', (newName, newColor) => {
      if (newName !== groupName) renameGroup(groupName, newName);
      if (newColor) setGroupColor(newName, newColor);
      else removeGroupColor(newName);
      refreshView();
    });
  };
  menu.appendChild(renameItem);

  const sortItem = document.createElement('button');
  sortItem.className = 'home-card-menu-item';
  sortItem.textContent = `${t('connectionSort')}…`;
  sortItem.onclick = () => {
    menu.remove();
    showGroupSortMenu({ x: event.clientX, y: event.clientY }, groupName, refreshView);
  };
  menu.appendChild(sortItem);

  const divColor = document.createElement('div');
  divColor.className = 'custom-context-menu-divider';
  menu.appendChild(divColor);

  const colorRow = document.createElement('div');
  colorRow.className = 'home-card-menu-colors';
  const currentColor = loadGroupColors()[groupName] || '';

  const noneColor = document.createElement('div');
  noneColor.className = `home-card-menu-color${!currentColor ? ' active' : ''}`;
  noneColor.style.border = '2px dashed var(--text-muted)';
  noneColor.title = t('homeGroupColorClear');
  noneColor.onclick = (e) => {
    e.stopPropagation();
    menu.remove();
    removeGroupColor(groupName);
    refreshView();
  };
  colorRow.appendChild(noneColor);

  for (const c of GROUP_COLORS) {
    const swatch = document.createElement('div');
    swatch.className = `home-card-menu-color${c === currentColor ? ' active' : ''}`;
    swatch.style.background = c;
    swatch.onclick = (e) => {
      e.stopPropagation();
      menu.remove();
      setGroupColor(groupName, c);
      refreshView();
    };
    colorRow.appendChild(swatch);
  }
  menu.appendChild(colorRow);

  const div2 = document.createElement('div');
  div2.className = 'custom-context-menu-divider';
  menu.appendChild(div2);

  const dupItem = document.createElement('button');
  dupItem.className = 'home-card-menu-item';
  dupItem.textContent = t('homeGroupDuplicate');
  dupItem.onclick = () => {
    menu.remove();
    duplicateGroup(groupName);
    refreshView();
  };
  menu.appendChild(dupItem);

  const deleteItem = document.createElement('button');
  deleteItem.className = 'home-card-menu-item danger';
  deleteItem.textContent = t('homeGroupDelete');
  deleteItem.onclick = async () => {
    menu.remove();
    const { confirm: tauriConfirm } = await import('@tauri-apps/plugin-dialog');
    const confirmed = await tauriConfirm(t('homeGroupDeleteConfirm'), { title: t('homeGroupDelete'), kind: 'warning' });
    if (confirmed) {
      deleteGroup(groupName);
      refreshView();
    }
  };
  menu.appendChild(deleteItem);

  document.body.appendChild(menu);
  clampMenu(menu);
  autoCloseMenu(menu);
}

/**
 * Some windows may edit a connection but must not act on the dialog's "connect"
 * outcome — sessions belong to the main window alone. Such a window installs a
 * delegate here and forwards the request (type + key only, never credentials).
 * Left unset (the main window) means "connect right here".
 *
 * Mirrors how the SSH dialog already hands its connect outcome to
 * `setSSHConnectHandler`.
 */
let editConnectDelegate: ((item: ConnectionItem) => void) | null = null;

export function setEditConnectDelegate(delegate: ((item: ConnectionItem) => void) | null): void {
  editConnectDelegate = delegate;
}

/**
 * Re-find a connection after an edit, matched on the fields its key is built from.
 *
 * Every key derives from user-editable data (`sshKey(name)`,
 * `jumpserverKey(name)`), so the key captured when the menu opened goes
 * stale the moment the user renames or re-points the connection. Anything that has
 * to act on the *edited* connection must look it up again instead of reusing it.
 */
export function findConnectionItem(
  type: ConnectionItem['type'],
  match: (raw: unknown) => boolean,
): ConnectionItem | undefined {
  return collectAllConnections().find((item) => item.type === type && match(item.raw));
}

/**
 * Run the edit flow for one connection.
 *
 * Runs in whichever window rendered the row.
 *
 * Every branch has to run `refreshView` once the dialog has saved: the store is
 * shared between windows but the DOM is not, so the list the user is looking at
 * keeps showing the row it was rendered from — an old name, an old host — until
 * something re-renders it. The dialogs also announce a save on the document, which
 * only a window running `setupDomEventListeners` (not this list's own window)
 * listens for, so the callback is what carries the news here. A save by the
 * JumpServer dialog already returned through this callback; SSH used to return
 * before reaching it.
 *
 * In the window that does run those listeners the list is now rendered twice, by
 * two identical calls. That costs one re-render and saves telling the dialogs which
 * window they are in, which they have no way of knowing.
 */
export function editConnection(item: ConnectionItem, refreshView: () => void = () => {}): void {
  if (item.type === 'ssh') {
    showSSHModal(item.raw as SSHConnectionConfig, () => refreshView());
    return;
  }
  // JumpServer: the dialog can request a connect, and a saved config changes the
  // row's name/detail, so the list has to re-render.
  void (async () => {
    const config = item.raw as JumpServerConfig;
    const { showJumpServerConfigDialog } = await import('./jumpserver-ui');
    const result = await showJumpServerConfigDialog(config);
    if (!result) return;
    refreshView();
    if (!result.connect) return;
    if (editConnectDelegate) {
      // Re-resolve first: renaming the config moves its key.
      const saved = findConnectionItem(
        'jumpserver',
        (raw) => (raw as JumpServerConfig).name === result.config.name,
      );
      if (saved) editConnectDelegate(saved);
      return;
    }
    const { handleJumpServerConnect } = await import('./jumpserver-handler');
    handleJumpServerConnect(result.config);
  })();
}

/**
 * Connection context menu.
 *
 * `onEdit` is for a list that wants the plain edit item instead of the extras
 * `appendSshConnectionMenuItems` attaches (a dev-only credential-recovery entry).
 * With several rows selected (`moveKeys`) the menu offers only what applies to
 * all of them: move and delete.
 */
export function showConnectionContextMenu(
  event: MouseEvent,
  item: ConnectionItem,
  currentGroup: string | null,
  refreshView: () => void,
  onEdit?: () => void,
  /**
   * The current selection, when the right-clicked row is part of one. The "move
   * to group" entries then act on all of it — a menu that moved only the row
   * under the cursor would make a multi-row selection look broken.
   */
  moveKeys?: readonly string[],
): void {
  removeContextMenu();
  const menu = document.createElement('div');
  menu.className = 'home-card-menu';
  menu.style.left = `${event.clientX}px`;
  menu.style.top = `${event.clientY}px`;

  const moving = moveKeys && moveKeys.length > 0 ? [...moveKeys] : [item.key];
  const batch = moving.length > 1;
  const suffix = batch ? ` (${moving.length})` : '';

  // "Connect" first: on the home page a click only selects, so the menu is the
  // other quick way in besides a double-click.
  if (!batch) {
    const connectItem = document.createElement('button');
    connectItem.className = 'home-card-menu-item';
    connectItem.textContent = t('sshConnectBtn');
    connectItem.onclick = () => { menu.remove(); handleConnectionClick(item); };
    menu.appendChild(connectItem);
    const divider = document.createElement('div');
    divider.className = 'custom-context-menu-divider';
    menu.appendChild(divider);
  }

  // Editing is a one-connection action: with several rows picked the menu only
  // offers what applies to all of them (move, delete).
  if (batch) {
    // No edit entry.
  } else if (onEdit) {
    const editItem = document.createElement('button');
    editItem.className = 'home-card-menu-item';
    editItem.textContent = t('homeEditConnection');
    editItem.onclick = () => { menu.remove(); onEdit(); };
    menu.appendChild(editItem);
  } else if (item.type === 'ssh') {
    appendSshConnectionMenuItems(menu, item.raw as SSHConnectionConfig, t('homeEditConnection'), () => {
      menu.remove();
      editConnection(item, refreshView);
    });
  } else {
    const editItem = document.createElement('button');
    editItem.className = 'home-card-menu-item';
    editItem.textContent = t('homeEditConnection');
    editItem.onclick = () => { menu.remove(); editConnection(item, refreshView); };
    menu.appendChild(editItem);
  }

  /**
   * Would this destination change nothing at all?
   *
   * The entry for a row's own group used to be hidden by comparing that group
   * with the group of the row under the cursor — correct while a menu could only
   * move one row, and wrong as soon as it can move a selection: with rows picked
   * in A and B and the cursor on an A row, every B row could no longer be moved
   * into A, which is the one destination the user was most likely reaching for.
   * The question is per *batch*: hide a destination only when the whole batch is
   * already there.
   */
  const targetsNothing = (target: string | null): boolean =>
    moving.every((key) => (getConnectionGroup(key) ?? null) === target);

  // Destinations sit in a "分组" submenu, so a long group list doesn't
  // push "delete" off the bottom of the menu.
  const destinations: [string, string | null][] = [
    ...loadGroupOrder().filter((g) => !targetsNothing(g)).map((g): [string, string | null] => [g, g]),
    ...(targetsNothing(null) ? [] : [[t('homeGroupUngrouped'), null] as [string, string | null]]),
  ];
  if (destinations.length > 0) {
    if (!batch) {
      const divider = document.createElement('div');
      divider.className = 'custom-context-menu-divider';
      menu.appendChild(divider);
    }

    const moveItem = document.createElement('div');
    moveItem.className = 'home-card-menu-item has-submenu';
    moveItem.setAttribute('role', 'menuitem');
    moveItem.setAttribute('aria-haspopup', 'menu');
    moveItem.textContent = `${settings?.language === 'zh' ? '分组' : 'Group'}${suffix}`;
    const arrow = document.createElement('span');
    arrow.className = 'submenu-arrow';
    arrow.innerHTML = icon('chevronRight');
    moveItem.appendChild(arrow);

    const submenu = document.createElement('div');
    submenu.className = 'home-card-menu home-card-submenu';
    submenu.setAttribute('role', 'menu');
    for (const [label, group] of destinations) {
      const target = document.createElement('button');
      target.type = 'button';
      target.className = 'home-card-menu-item';
      target.setAttribute('role', 'menuitem');
      target.textContent = label;
      target.onclick = () => {
        menu.remove();
        assignConnectionsToGroup(moving, group);
        refreshView();
      };
      submenu.appendChild(target);
    }
    moveItem.appendChild(submenu);
    // Open towards whichever side has room.
    moveItem.addEventListener('mouseenter', () => {
      const rect = moveItem.getBoundingClientRect();
      submenu.classList.toggle('flip', rect.right + 180 > window.innerWidth);
    });
    menu.appendChild(moveItem);
  }

  if (menu.childElementCount > 0) {
    const divider2 = document.createElement('div');
    divider2.className = 'custom-context-menu-divider';
    menu.appendChild(divider2);
  }

  const deleteItem = document.createElement('button');
  deleteItem.className = 'home-card-menu-item danger';
  deleteItem.textContent = `${t('sshDeleteConnection')}${suffix}`;
  deleteItem.onclick = () => {
    menu.remove();
    if (batch) {
      void handleDeleteConnections(moving, refreshView);
      return;
    }
    void handleDeleteConnection(item, refreshView).catch((error) => {
      console.error('[connections] Unable to delete credential:', error);
    });
  };
  menu.appendChild(deleteItem);

  document.body.appendChild(menu);
  clampMenu(menu);
  autoCloseMenu(menu);
}

async function handleDeleteConnection(item: ConnectionItem, refreshView: () => void): Promise<void> {
  try {
    if (item.type === 'ssh') {
      await removeSSHConnection((item.raw as SSHConnectionConfig).name);
    } else if (item.type === 'jumpserver') {
      await removeJumpServerConfig((item.raw as JumpServerConfig).name);
    }
  } catch (error) {
    // The credential is still there, so nothing changed. Tell the user (a
    // silent console.error makes a failed delete look like a dead button — the
    // app has no visible console), then re-throw:
    // listeners must not hear about a mutation that never happened. The caller
    // logs the error.
    showToast({
      title: t('connectionDeleteFailedTitle'),
      body: t('connectionDeleteFailedBody'),
    });
    throw error;
  }
  // The connection is gone for good, so local metadata and the view must follow
  // it — even if writing the group map misbehaves, the stale row cannot stay.
  try {
    removeConnectionGroup(item.key);
  } finally {
    refreshView();
  }
}

/**
 * Delete every connection in a multi-row selection.
 *
 * A single delete runs without a prompt, as it always has; several at once is
 * easy to trigger by accident, so it asks first. Each connection is removed on
 * its own: one that fails (its credential could not be deleted) stays, the rest
 * go, and the user hears about the failures once rather than once per row.
 */
export async function handleDeleteConnections(keys: readonly string[], refreshView: () => void): Promise<void> {
  const items = collectAllConnections().filter((i) => keys.includes(i.key));
  if (items.length === 0) return;
  const zh = settings?.language === 'zh';
  const { confirm: tauriConfirm } = await import('@tauri-apps/plugin-dialog');
  const message = items.length === 1
    ? (zh ? `删除连接“${items[0].name}”？此操作无法撤销。` : `Delete "${items[0].name}"? This cannot be undone.`)
    : (zh ? `删除选中的 ${items.length} 个连接？此操作无法撤销。` : `Delete ${items.length} selected connections? This cannot be undone.`);
  const confirmed = await tauriConfirm(
    message,
    { title: t('sshDeleteConnection'), kind: 'warning' },
  );
  if (!confirmed) return;

  let failed = 0;
  for (const target of items) {
    try {
      if (target.type === 'ssh') {
        await removeSSHConnection((target.raw as SSHConnectionConfig).name);
      } else if (target.type === 'jumpserver') {
        await removeJumpServerConfig((target.raw as JumpServerConfig).name);
      }
    } catch (error) {
      failed += 1;
      console.error('[connections] Unable to delete credential:', error);
      continue;
    }
    try {
      removeConnectionGroup(target.key);
    } catch (error) {
      console.error('[connections] Unable to clear group for deleted connection:', error);
    }
  }
  if (failed > 0) {
    showToast({ title: t('connectionDeleteFailedTitle'), body: t('connectionDeleteFailedBody') });
  }
  refreshView();
}

// ─── Helpers ───

function removeContextMenu(): void {
  document.querySelector('.home-card-menu')?.remove();
}

function clampMenu(menu: HTMLElement): void {
  const rect = menu.getBoundingClientRect();
  if (rect.right > window.innerWidth) menu.style.left = `${Math.max(4, window.innerWidth - rect.width - 4)}px`;
  if (rect.bottom > window.innerHeight) menu.style.top = `${Math.max(4, window.innerHeight - rect.height - 4)}px`;
}

function autoCloseMenu(menu: HTMLElement): void {
  const cleanup = (event?: Event) => {
    // A click on a submenu's own entry ("分组") only opens the submenu.
    const target = event?.target as Element | null;
    if (target?.closest?.('.has-submenu') && !target.closest('.home-card-submenu')) return;
    menu.remove();
    document.removeEventListener('click', cleanup, true);
  };
  document.addEventListener('click', cleanup, true);
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Group modal (new / rename) ───

export function showGroupModal(
  currentName: string,
  currentColor: string,
  onConfirm: (name: string, color: string) => void,
): void {
  const overlay = document.createElement('div');
  overlay.className = 'group-modal-overlay';

  const modal = document.createElement('div');
  modal.className = 'group-modal';

  const header = document.createElement('div');
  header.className = 'group-modal-header';
  header.textContent = currentName ? t('homeGroupRename') : t('homeGroupNew');
  modal.appendChild(header);

  const body = document.createElement('div');
  body.className = 'group-modal-body';

  const nameInput = document.createElement('input');
  nameInput.className = 'group-modal-input';
  nameInput.type = 'text';
  nameInput.placeholder = t('homeGroupNewName');
  nameInput.value = currentName;
  body.appendChild(nameInput);

  // Validation has to be visible: a reserved name is refused by `createGroup` /
  // `renameGroup`, so accepting the dialog and closing silently would look like
  // the group was created and then lost. See `isReservedGroupName`.
  const nameError = document.createElement('div');
  nameError.className = 'group-modal-error';
  nameError.hidden = true;
  body.appendChild(nameError);

  const clearNameError = () => { nameError.hidden = true; nameError.textContent = ''; };
  nameInput.oninput = clearNameError;

  let selectedColor = currentColor;
  const colorPicker = document.createElement('div');
  colorPicker.className = 'group-color-picker';

  const noneSwatch = document.createElement('div');
  noneSwatch.className = `group-color-swatch-none${!selectedColor ? ' selected' : ''}`;
  noneSwatch.textContent = '×';
  noneSwatch.onclick = () => {
    selectedColor = '';
    colorPicker.querySelectorAll('.selected').forEach(el => el.classList.remove('selected'));
    noneSwatch.classList.add('selected');
  };
  colorPicker.appendChild(noneSwatch);

  for (const c of GROUP_COLORS) {
    const swatch = document.createElement('div');
    swatch.className = `group-color-swatch${c === selectedColor ? ' selected' : ''}`;
    swatch.style.background = c;
    swatch.onclick = () => {
      selectedColor = c;
      colorPicker.querySelectorAll('.selected').forEach(el => el.classList.remove('selected'));
      swatch.classList.add('selected');
    };
    colorPicker.appendChild(swatch);
  }
  body.appendChild(colorPicker);

  const actions = document.createElement('div');
  actions.className = 'group-modal-actions';

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'group-modal-btn';
  cancelBtn.textContent = t('sshUnsavedCancel');
  cancelBtn.onclick = () => overlay.remove();
  actions.appendChild(cancelBtn);

  const confirmBtn = document.createElement('button');
  confirmBtn.className = 'group-modal-btn group-modal-btn-primary';
  confirmBtn.textContent = currentName ? t('homeGroupRename') : t('homeGroupNew');
  confirmBtn.onclick = () => {
    const name = nameInput.value.trim();
    if (!name) return;
    if (isReservedGroupName(name)) {
      nameError.textContent = t('homeGroupNameReserved');
      nameError.hidden = false;
      nameInput.focus();
      nameInput.select();
      return;
    }
    overlay.remove();
    onConfirm(name, selectedColor);
  };
  actions.appendChild(confirmBtn);

  body.appendChild(actions);
  modal.appendChild(body);
  overlay.appendChild(modal);

  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  nameInput.onkeydown = (e) => {
    if (e.key === 'Enter') confirmBtn.click();
    if (e.key === 'Escape') overlay.remove();
  };

  document.body.appendChild(overlay);
  setTimeout(() => { nameInput.focus(); nameInput.select(); }, 50);
}
