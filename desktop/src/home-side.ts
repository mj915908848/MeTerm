import { sortGroupConnections } from './connection-sort';
import { showGroupSortMenu } from './group-sort-menu';
// Home left sidebar — compact grouped connection list (search-filtered).
// Reuses the connection data + context menu from home-dashboard-left.

import { t } from './i18n';
import { icon } from './icons';
import { settings, supportsConnectionWorkflow } from './app-state';
import {
  type ConnectionItem,
  collectAllConnections,
  filterConnections,
  escapeHtml,
  showConnectionContextMenu,
} from './home-dashboard-left';
import {
  loadGroupMap,
  visibleGroupName,
  loadGroupOrder,
  loadGroupCollapsed,
  loadGroupColors,
  toggleGroupCollapsed,
} from './connection-groups';

const UNGROUPED = '__ungrouped__';
const L = (zh: string, en: string): string => (settings?.language === 'zh' ? zh : en);

const STAR_SVG = icon('star', 12);

// Favourites live in connection-pins.ts; re-exported for existing callers.
import { isPinned, togglePin } from './connection-pins';
export { isPinned, loadPinned, togglePin } from './connection-pins';

export interface SidebarListDeps {
  isCurrent?: (item: ConnectionItem) => boolean;
  library?: {
    matches: (item: ConnectionItem, group: string) => boolean;
    details: (item: ConnectionItem) => void;
  };
  onSelect: (item: ConnectionItem) => void;
  refresh: () => void;
  getSelectedKey: () => string | null;
  /**
   * Run the edit flow for a row. Optional: without it the menu builder uses the
   * full in-window menu (`appendSshConnectionMenuItems`), which attaches a
   * dev-only credential-recovery entry. A caller that wants only the plain edit
   * entry passes its own runner.
   */
  onEdit?: (item: ConnectionItem) => void;
  /** Multi-select: rows the owning window currently holds. */
  isRowSelected?: (key: string) => boolean;
  /**
   * Multi-select: the keys the owning window holds right now.
   *
   * The row menu needs this so that "move to group" can act on the whole
   * selection rather than the row under the cursor — see the `moveKeys`
   * parameter of `showConnectionContextMenu`. Optional on purpose: a list with
   * no selection concept, or a caller that does not pass it, keeps the
   * single-row behaviour instead of silently moving nothing.
   */
  getSelection?: () => string[];
  /**
   * Multi-select: called on every row click before anything opens. Returning
   * true also opens the connection — which is what an unmodified click must
   * keep doing. `visibleKeys` is the rendered row order, so a shift-click can
   * range over exactly what is on screen.
   */
  onRowClick?: (
    item: ConnectionItem,
    mods: { toggle: boolean; range: boolean },
    visibleKeys: string[],
  ) => boolean;
  /**
   * Double-click on a row. The home page uses it to connect, because there a
   * single click only selects (a click that connects is too easy to trigger by
   * accident while managing connections).
   */
  onRowActivate?: (item: ConnectionItem, forceNew?: boolean) => void;
  /** Group header right-click. `null` addresses the ungrouped bucket. */
  onGroupContextMenu?: (event: MouseEvent, group: string | null) => void;
}

/** Render the grouped, filtered connection list into `listEl`. */
export function renderSidebarList(listEl: HTMLElement, headerSlot: HTMLElement | null, query: string, deps: SidebarListDeps): void {
  listEl.innerHTML = '';
  listEl.classList.remove('is-faded', 'at-top', 'at-bottom');
  if (headerSlot) headerSlot.innerHTML = '';
  const library = deps.library;
  const matches = filterConnections(collectAllConnections(), query);

  const groupMap = loadGroupMap();
  const all = library ? matches.filter(item =>
    library.matches(item, visibleGroupName(groupMap[item.key]) || UNGROUPED)) : matches;
  const order = loadGroupOrder();
  const collapsed = loadGroupCollapsed();
  const colors = loadGroupColors();
  const selectedKey = deps.getSelectedKey();

  const buckets = new Map<string, ConnectionItem[]>();
  for (const item of all) {
    // Read through `visibleGroupName`: a connection still filed under a name the
    // app owns (see `connection-groups.ts`) is shown as ungrouped rather than
    // under a header the group list refuses to address.
    const g = visibleGroupName(groupMap[item.key]) || UNGROUPED;
    if (!buckets.has(g)) buckets.set(g, []);
    buckets.get(g)!.push(item);
  }

  // A named group is rendered even when it holds nothing: it is the drop target
  // a user creates one moment before dragging rows into it, and hiding it would
  // make the group they just made look like it never happened. While searching
  // the list stays limited to groups that actually matched.
  const groupNames: string[] = [];
  for (const g of order) if (g !== UNGROUPED && (buckets.has(g) || !query)) groupNames.push(g);
  for (const g of buckets.keys()) if (g !== UNGROUPED && !groupNames.includes(g)) groupNames.push(g);
  // The ungrouped bucket is the list's root: it is always there, so there is
  // always somewhere to drag a row out of a group.
  if (!query || buckets.has(UNGROUPED)) groupNames.push(UNGROUPED);

  // Only the ungrouped bucket and no connections at all → the plain empty state.
  if (all.length === 0 && (library || query || groupNames.length <= 1)) {
    const empty = document.createElement('div');
    empty.className = 'home-side-empty';
    empty.textContent = query ? L('无匹配连接', 'No matching connections') : L('暂无连接，点上方按钮新建', 'No connections yet — add one above');
    if (library) {
      empty.innerHTML = icon('server');
      empty.append(query || matches.length ? L('当前筛选下没有连接', 'No connections match this filter')
        : L('还没有保存的连接', 'No saved connections yet'));
    }
    listEl.appendChild(empty);
    return;
  }

  // Single group → pull its header into the crisp fixed slot above the list, and put
  // only its rows in the (featherable) scroll area. Multiple groups → keep everything
  // in the scroll with no feather (the group names structure the list).
  const singleGroup = !!headerSlot && groupNames.length === 1;

  // Rows are ordered by their group's saved sort mode — the exact call the home
  // page's cards make, so the two lists can never disagree about the order.
  const plan = groupNames.map(g => ({
    name: g,
    items: sortGroupConnections(buckets.get(g) ?? [], g, settings.language),
    collapsed: !library && !query && collapsed.has(g),
  }));

  // The rows actually on screen, in render order. A shift-click ranges over this
  // and nothing else, so a range can never silently swallow a collapsed group.
  const visibleKeys: string[] = [];
  for (const entry of plan) {
    if (entry.collapsed) continue;
    for (const item of entry.items) visibleKeys.push(item.key);
  }

  for (const { name: g, items, collapsed: isCollapsed } of plan) {
    const isUngrouped = g === UNGROUPED;

    const header = document.createElement('div');
    header.className = 'home-side-group' + (isCollapsed ? ' collapsed' : '');
    header.dataset.group = g;
    // A group's colour (set from its right-click menu) marks its header with a dot.
    const color = isUngrouped ? '' : colors[g] ?? '';
    const dot = /^#[0-9a-f]{3,8}$/i.test(color) ? `<span class="hsg-dot" style="background:${color}"></span>` : '';
    header.innerHTML = `<span class="hsg-chevron">${icon('chevronRight')}</span>${dot}`
      + `<span class="hsg-name">${isUngrouped ? t('homeGroupUngrouped') : escapeHtml(g)}</span>`;
    header.onclick = () => {
      if (query) return; // can't collapse while filtering
      toggleGroupCollapsed(g);
      deps.refresh();
    };
    // Sorting lives in the header's right-click menu: a sort button on every
    // header made the list a column of icons. A surface with its own group menu
    // (the home page) puts the sort modes in it; otherwise the menu is just them.
    header.title = isUngrouped ? '' : g;
    header.oncontextmenu = (event) => {
      event.preventDefault();
      if (deps.onGroupContextMenu) deps.onGroupContextMenu(event, isUngrouped ? null : g);
      else showGroupSortMenu({ x: event.clientX, y: event.clientY }, g, deps.refresh);
    };
    if (!library) (singleGroup ? headerSlot! : listEl).appendChild(header);
    if (library && !items.length) continue;

    if (isCollapsed) continue;

    if (items.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'home-side-group-empty';
      hint.textContent = t('connectionGroupEmptyHint');
      listEl.appendChild(hint);
      continue;
    }

    for (const item of items) {
      const row = document.createElement('div');
      row.className = `home-side-row home-side-row-${item.type}` + (item.key === selectedKey ? ' selected' : '');
      if (deps.isCurrent?.(item)) row.setAttribute('aria-current', 'true');
      row.dataset.key = item.key;
      row.dataset.group = g;
      if (deps.isRowSelected?.(item.key)) row.classList.add('hsr-picked');
      const pinned = isPinned(item.key);
      const status = item.sessions?.length ? 'connected' : item.attempt?.status;
      const label = item.sessions?.length ? t('connected') + ' · ' + item.sessions.length : item.attempt?.label;
      const name = `<span class="hsr-name" title="${escapeHtml(library ? item.name : item.detail)}">${escapeHtml(item.name)}</span>`;
      row.innerHTML = (library ? '' : `<span class="hsr-icon">${icon('ssh')}</span>`)
        + (supportsConnectionWorkflow
          ? `<span class="hsr-identity">${name}<bdi dir="ltr" class="hsr-address" title="${escapeHtml(item.detail)}">${escapeHtml(item.detail)}</bdi></span>`
          : name)
        + (status && label ? `<span class="hcm-live hcm-live-${status}">${escapeHtml(label)}</span>` : '')
        + `<button class="hsr-pin${pinned ? ' pinned' : ''}" type="button" tabindex="-1" title="${L('收藏', 'Pin')}">${STAR_SVG}</button>`;
      if (library) {
        const pin = row.querySelector('button')!;
        pin.tabIndex = 0;
        pin.setAttribute('aria-pressed', String(pinned));
        pin.setAttribute('aria-label', pin.title + ' ' + item.name);
        const group = document.createElement('span');
        group.className = 'library-group';
        group.title = group.textContent = isUngrouped ? t('homeGroupUngrouped') : g;
        const action = document.createElement('button');
        action.type = 'button';
        action.className = 'library-connect';
        action.textContent = item.sessions?.length ? L('切换到终端', 'Switch to tab')
          : item.attempt?.status === 'failed' ? L('重试', 'Retry')
          : item.attempt?.status === 'connecting' ? L('查看进度', 'View progress') : L('连接', 'Connect');
        action.title = action.textContent + ' · ' + L('按住 Shift 新建会话', 'Shift to open a new session');
        action.setAttribute('aria-label', action.textContent + ' ' + item.name);
        action.onclick = e => { e.stopPropagation(); deps.onRowActivate?.(item, e.shiftKey); };
        const details = document.createElement('button');
        details.type = 'button';
        details.className = 'library-details';
        details.innerHTML = icon('chevronRight');
        details.title = L('连接详情', 'Connection details');
        details.setAttribute('aria-label', details.title + ' ' + item.name);
        details.onclick = e => { e.stopPropagation(); library.details(item); };
        if (!status || !label) {
          const idle = document.createElement('span');
          idle.className = 'hcm-live library-idle';
          idle.textContent = L('未连接', 'Idle');
          row.append(idle);
        }
        row.append(group, action, details);
      }
      const onRowClick = deps.onRowClick;
      row.onclick = (event) => {
        if (!onRowClick) { deps.onSelect(item); return; }
        const connect = onRowClick(item, {
          toggle: event.metaKey || event.ctrlKey,
          range: event.shiftKey,
        }, visibleKeys);
        if (connect) deps.onSelect(item);
      };
      if (deps.onRowActivate) {
        const activate = deps.onRowActivate;
        row.ondblclick = (event) => {
          if ((event.target as HTMLElement).closest('button')) return;
          activate(item, event.shiftKey);
        };
      }
      row.oncontextmenu = (e) => {
        e.preventDefault();
        // Only a selection that *contains* this row may act for it. Right-
        // clicking a row outside the current selection means "just this row", and
        // letting a stale selection move instead is exactly how a batch menu ends
        // up moving rows the user is not pointing at.
        const selection = deps.getSelection?.();
        const moveKeys = selection?.includes(item.key) ? selection : undefined;
        showConnectionContextMenu(
          e,
          item,
          isUngrouped ? null : g,
          deps.refresh,
          deps.onEdit ? () => deps.onEdit!(item) : undefined,
          moveKeys,
        );
      };
      const pinBtn = row.querySelector('.hsr-pin') as HTMLButtonElement;
      pinBtn.onclick = (e) => {
        e.stopPropagation();
        togglePin(item.key);
        deps.refresh();
      };
      listEl.appendChild(row);
    }
  }

  // Feather the rows' top/bottom only when the single group's list overflows. The lone
  // header sits crisp in the slot above; with multiple groups we never feather.
  if (singleGroup) {
    const overflow = listEl.clientHeight > 0 && listEl.scrollHeight > listEl.clientHeight + 1;
    listEl.classList.toggle('is-faded', overflow);
    // Fresh render is scrolled to top → keep the first row crisp (no top fade yet).
    listEl.classList.toggle('at-top', listEl.scrollTop <= 0);
    listEl.classList.toggle('at-bottom', listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 1);
  }
}
