import { shortcutLabel } from './shortcuts';
/**
 * home-connection-manager.ts — the home page's saved-connection manager.
 *
 * Desktop starts with group filters and a table. Opening details returns
 * the same list to the left, with the selected connection on the right.
 * A selected SSH connection is shown read-only first (its facts
 * and connect / edit / duplicate / delete); "edit" swaps in the SSH form,
 * embedded in the pane instead of a modal, and saving returns to the view.
 *
 * A single click only *selects*. Connecting takes a double-click, Enter, or the
 * "connect" button — on a page for managing connections, a click that opens a
 * session is too easy to trigger by accident. (The quick switcher is for
 * picking, so a click there still connects.)
 *
 * ⌘/Ctrl-click and Shift-click select several (rules in connection-selection.ts);
 * the right pane then offers the batch actions. Rows drag onto a group header.
 * With nothing selected, the right pane shows the page's start content: search,
 * the new-session grid and recent connections. The "home" entry at the top of
 * the list is the way back to it.
 */
import { t } from './i18n';
import { settings, isMacPlatform, supportsConnectionWorkflow } from './app-state';
import { createOverlayScrollbar } from './overlay-scrollbar';
import { loadPinned, renderSidebarList } from './home-side';
import {
  collectAllConnections,
  createAssetHistoryRow,
  renderStartLists,
  setStartEditDelegate,
  editConnection,
  escapeHtml,
  handleConnectionClick,
  handleDeleteConnections,
  showGroupContextMenu,
  showGroupModal,
  showActionMenu,
  type ConnectionItem,
} from './home-dashboard-left';
import {
  assignConnectionsToGroup,
  createGroup,
  getJSAssetHistoryByFrequency,
  loadGroupMap,
  loadGroupOrder,
  setGroupColor,
  sshKey,
  visibleGroupName,
} from './connection-groups';
import { attachConnectionDrag } from './connection-drag';
import { pruneSelection, resolveRowClick } from './connection-selection';
import { icon } from './icons';
import { showGroupSortMenu } from './group-sort-menu';
import { UNGROUPED_GROUP } from './connection-sort';
import { createEmbeddedSSHForm, loadRecentConnections, type SSHConnectionConfig } from './ssh';
import type { JumpServerConfig } from './jumpserver-api';

/** Bilingual text for strings that are not in the i18n table or carry a count. */
const L = (zh: string, en: string): string => (settings?.language === 'zh' ? zh : en);

// Selection outlives the view: the home page is rebuilt on every switch back to
// it, and coming back should show the connection you were looking at.
let picked: string[] = [];
let anchor: string | null = null;
/** "new" shows an empty SSH form (or a prefilled copy) in the right pane. */
let draft: { prefill?: SSHConnectionConfig } | null = null;
/** The shown SSH connection is open in its form rather than its read-only view. */
let editing = false;
/**
 * Detail selection stays independent while editing and during multi-selection.
 */
let shown: string | null = null;

const MORE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18" cy="12" r="1.6" fill="currentColor"/></svg>';

interface Mounted {
  root: HTMLElement;
  refresh: () => void;
}
let mounted: Mounted | null = null;

/** Re-render the manager if the home page is showing it. */
export function refreshConnectionManager(): void {
  if (mounted && !mounted.root.isConnected) mounted = null;
  mounted?.refresh();
}

/** The SSH dialog's pill buttons, so the page reads as one with the form it embeds. */
function button(label: string, onClick: () => void, kind: 'primary' | 'danger' | 'secondary' = 'secondary'): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `ssh-btn ssh-btn-${kind}`;
  b.textContent = label;
  b.onclick = onClick;
  return b;
}

/** A quiet square button holding just an icon ("+", "⋯"). */
function iconButton(svg: string, label: string, onClick: (el: HTMLButtonElement) => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'hcm-icon-btn';
  b.innerHTML = svg;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.setAttribute('aria-haspopup', 'menu');
  b.onclick = () => onClick(b);
  return b;
}

export function createConnectionManager(startContent: HTMLElement, refreshOverview?: () => void): HTMLElement {
  const root = document.createElement('div');
  root.className = 'hcm';

  // ── Left pane: the list ──
  const left = document.createElement('div');
  left.className = 'hcm-list-pane';

  const toolbar = document.createElement('div');
  toolbar.className = 'hcm-toolbar';
  const searchWrap = document.createElement('div');
  searchWrap.className = 'home-side-search hcm-search';
  searchWrap.innerHTML = `<span class="home-side-search-icon"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg></span>`;
  const searchInput = document.createElement('input');
  searchInput.className = 'home-side-search-input';
  searchInput.type = 'text';
  searchInput.id = 'hcm-search';
  searchInput.placeholder = L('筛选连接…', 'Filter connections…');
  searchInput.setAttribute('aria-label', searchInput.placeholder);
  if (supportsConnectionWorkflow) {
    searchInput.type = 'button';
    searchInput.value = L('全局搜索…', 'Search all…');
    searchInput.setAttribute('aria-label', t('globalSearch'));
    searchInput.onclick = () => document.dispatchEvent(new Event('open-global-search'));
    searchInput.addEventListener('filter-connections', event => {
      const query = (event as CustomEvent<string>).detail;
      searchInput.dataset.filter = query;
      if (library) { category = 'all'; groupFilter = ''; picked = []; anchor = null; }
      searchInput.value = query || L('全局搜索…', 'Search all…');
      clear.hidden = !query;
      renderList();
    });
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.hidden = true;
    clear.className = 'hcm-clear';
    clear.textContent = '×';
    clear.title = L('清除筛选', 'Clear filter');
    clear.onclick = () => searchInput.dispatchEvent(new CustomEvent('filter-connections', { detail: '' }));
    searchWrap.append(searchInput, clear);
  } else searchWrap.appendChild(searchInput);
  if (supportsConnectionWorkflow) searchInput.title = t('globalSearch') + ' · ' + shortcutLabel('search', settings?.shortcuts, isMacPlatform);
  // New connection / new group live behind one "+" so the list starts higher.
  const addBtn = iconButton(icon('plus'), L('新建', 'New'), (el) => {
    showActionMenu(el, [
      { label: L('新建 SSH 连接', 'New SSH connection'), onPick: () => { void open(null, { draft: {} }); } },
      {
        label: L('新建分组', 'New group'),
        onPick: () => {
          showGroupModal('', '', (name, color) => {
            createGroup(name);
            if (color) setGroupColor(name, color);
            announce();
          });
        },
      },
    ]);
  });
  // One sort control for the whole list; a single group's sort is in its
  // header's right-click menu.
  const sortBtn = iconButton(icon('sort'), t('connectionSort'), (el) => {
    showGroupSortMenu(el, [...loadGroupOrder(), UNGROUPED_GROUP], announce);
  });
  sortBtn.classList.add('hcm-sort-btn');
  toolbar.append(searchWrap, sortBtn, addBtn);
  left.appendChild(toolbar);

  // The way back to the start content once a connection is selected. Drawn as
  // a list row so it reads as the first entry of the list.
  const homeNav = document.createElement('button');
  homeNav.type = 'button';
  homeNav.className = 'home-side-row hcm-home';
  homeNav.innerHTML = `<span class="hsr-icon">${icon('home')}</span><span class="hsr-name">${escapeHtml(L('首页', 'Home'))}</span>`;
  left.appendChild(homeNav);

  const filters = document.createElement('nav');
  filters.className = 'library-filters';
  let category: 'all' | 'pins' | 'recent' | 'group' = 'all';
  let groupFilter = '';
  const library = supportsConnectionWorkflow && !!refreshOverview;
  if (library) {
    homeNav.querySelector('.hsr-name')!.textContent = L('全部连接', 'All connections');
    left.appendChild(filters);
  }
  const groupHeader = document.createElement('div');
  groupHeader.className = 'home-side-grouphdr';
  left.appendChild(groupHeader);

  const list = document.createElement('div');
  list.className = 'home-side-list hcm-list';
  list.tabIndex = 0;
  list.setAttribute('aria-label', L('已保存的连接', 'Saved connections'));
  createOverlayScrollbar({ viewport: list, container: list });
  left.appendChild(list);

  const workspaceBtn = document.createElement('button');
  workspaceBtn.type = 'button';
  workspaceBtn.className = 'hcm-workspace';
  workspaceBtn.hidden = true;
  const batchBtn = document.createElement('button');
  batchBtn.type = 'button';
  batchBtn.className = 'hcm-workspace hcm-batch';
  batchBtn.hidden = true;
  batchBtn.textContent = L('批量操作…', 'Batch commands…');
  if (supportsConnectionWorkflow) left.append(workspaceBtn, batchBtn);

  // ── Right pane: whatever is selected ──
  const right = document.createElement('div');
  right.className = 'hcm-detail-pane';

  root.append(left, right);

  /** The embedded form currently shown, so a switch can ask before dropping edits. */
  let form: { isDirty: () => boolean } | null = null;
  /** What the right pane currently shows, so a refresh does not rebuild a form being typed in. */
  let shownKey = '';

  const confirmDiscard = async (): Promise<boolean> => {
    if (!form?.isDirty()) return true;
    const { confirm } = await import('@tauri-apps/plugin-dialog');
    return confirm(t('sshUnsavedConfirm'), { title: t('sshUnsavedConfirm'), kind: 'warning' });
  };

  const items = (): ConnectionItem[] => collectAllConnections();
  const itemFor = (key: string): ConnectionItem | undefined => items().find((i) => i.key === key);

  const connect = (item: ConnectionItem, forceNew = false): void => {
    handleConnectionClick(item, undefined, forceNew);
  };

  const selectedHosts = () => {
    const byKey = new Map(items().map(item => [item.key, item]));
    return picked.flatMap(key => {
      const item = byKey.get(key);
      if (item?.type !== 'ssh') return [];
      const { name, host, port, username } = item.raw as SSHConnectionConfig;
      return [{ name, host, port, username }];
    });
  };
  const updateWorkspaceButton = () => {
    batchBtn.hidden = workspaceBtn.hidden = !supportsConnectionWorkflow || picked.length < 2;
    if (workspaceBtn.hidden) return;
    workspaceBtn.disabled = picked.length > 64 || selectedHosts().length !== picked.length;
    batchBtn.hidden = workspaceBtn.disabled;
    workspaceBtn.textContent = workspaceBtn.disabled ? t('wsSshOnly') : t('wsFromHosts') + ' · ' + picked.length;
  };
  batchBtn.onclick = async () => {
    const byKey = new Map(items().map(item => [item.key, item]));
    const selected = picked.map(key => byKey.get(key));
    if (selected.length < 2 || selected.some(item => item?.type !== 'ssh')) return;
    (await import('./batch-commands')).openBatchCommands(selected as ConnectionItem[]);
  };
  workspaceBtn.onclick = async () => {
    const hosts = selectedHosts();
    if (hosts.length < 2 || hosts.length !== picked.length) return;
    (await import('./workspaces')).openHostWorkspace(hosts);
  };

  /** Keep the clicked DOM node mounted so native double-click still fires. */
  const select = (keys: string[], nextAnchor: string | null): void => {
    picked = keys;
    anchor = nextAnchor;
    updateWorkspaceButton();
    if (!supportsConnectionWorkflow) { renderList(); return; }
    for (const row of list.querySelectorAll<HTMLElement>('.home-side-row[data-key]')) {
      const selected = keys.includes(row.dataset.key!);
      row.classList.toggle('selected', selected && keys.length === 1);
      row.classList.toggle('hsr-picked', selected && keys.length > 1);
    }
    if (!browsing() && !form && !draft && !editing && keys.length === 1 && shown !== keys[0]) {
      shown = keys[0];
      renderDetail();
    }
  };

  /**
   * Change what the right pane shows (a connection, its form, a new-connection
   * form, or the start content with `null`), asking first if a form has unsaved
   * edits. The opened connection becomes the selection.
   */
  const open = async (key: string | null, opts: { edit?: boolean; draft?: typeof draft } = {}): Promise<void> => {
    const nextDraft = opts.draft ?? null;
    const nextEditing = !!opts.edit;
    const same = key === shown && nextDraft === draft && nextEditing === editing;
    if (same && (key !== null || picked.length === 0)) return;
    if (!same && !(await confirmDiscard())) return;
    shown = key;
    draft = nextDraft;
    editing = nextEditing;
    picked = key ? [key] : [];
    anchor = key;
    render();
  };

  /** Switch the selected SSH connection between its view and its form. */
  const setEditing = async (on: boolean): Promise<void> => {
    if (!on && !(await confirmDiscard())) return;
    editing = on;
    renderDetail();
  };

  const moveKeys = (keys: readonly string[], group: string | null): void => {
    if (keys.length === 0) return;
    const map = loadGroupMap();
    if (!keys.some((key) => visibleGroupName(map[key]) !== group)) return;
    assignConnectionsToGroup(keys, group);
    announce();
  };

  /** A connection changed: re-render this page (and anything else listening). */
  const announce = (): void => {
    document.dispatchEvent(new CustomEvent('ssh-connections-changed'));
  };

  const browsing = () => library && !shown && !draft;
  function choose(next: typeof category, group = '') {
    category = next;
    groupFilter = group;
    picked = [];
    anchor = null;
    renderList();
  }
  function renderFilters() {
    filters.replaceChildren();
    const add = (name: string, value: typeof category, group = '') => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = name;
      btn.className = 'library-filter';
      btn.setAttribute('aria-pressed', String(category === value && group === groupFilter));
      btn.onclick = () => choose(value, group);
      filters.append(btn);
      return btn;
    };
    add(L('☆　收藏', '☆  Favorites'), 'pins');
    add(L('◷　最近访问', '◷  Recent'), 'recent');
    const label = document.createElement('small');
    label.textContent = L('分组', 'Groups');
    filters.append(label);
    const groups = new Set([...loadGroupOrder(), ...Object.values(loadGroupMap()).map(visibleGroupName)]);
    if (category === 'group' && !groups.has(groupFilter) && groupFilter !== UNGROUPED_GROUP) category = 'all';
    groups.add(UNGROUPED_GROUP);
    for (const g of groups) {
      if (!g) continue;
      const btn = add(g === UNGROUPED_GROUP ? t('homeGroupUngrouped') : g, 'group', g);
      btn.classList.add('home-side-group');
      btn.dataset.group = g;
      btn.oncontextmenu = e => {
        e.preventDefault();
        if (g === UNGROUPED_GROUP) showGroupSortMenu(btn, g, announce);
        else showGroupContextMenu(e, g, announce);
      };
    }
    homeNav.classList.toggle('active', category === 'all');
  }

  const renderList = (): void => {
    const table = browsing();
    if (library) {
      root.classList.toggle('library-open', table);
      if (table) {
        renderFilters();
        if (list.parentElement !== startContent) startContent.appendChild(list);
      } else if (list.parentElement !== left) left.insertBefore(list, workspaceBtn);
    }
    const pins = table && category === 'pins' ? loadPinned() : null;
    const recent = table && category === 'recent' ? new Set(loadRecentConnections().map(c => sshKey(c.name))) : null;
    const scrollTop = list.scrollTop;
    renderSidebarList(list, table ? null : groupHeader, supportsConnectionWorkflow ? searchInput.dataset.filter ?? '' : searchInput.value.trim(), {
      library: table ? {
        matches: (item, group) => category === 'group' ? groupFilter === group
          : pins ? pins.has(item.key) : recent ? recent.has(item.key) : true,
        details: item => { void open(item.key); },
      } : undefined,
      onSelect: connect,
      refresh: announce,
      getSelectedKey: () => (picked.length === 1 ? picked[0] : null),
      isRowSelected: (key) => picked.length > 1 && picked.includes(key),
      getSelection: () => [...picked],
      // "Edit" from the row menu goes straight to the connection's form.
      onEdit: (item) => {
        if (item.type === 'ssh') void open(item.key, { edit: true });
        else editConnection(item, announce);
      },
      onRowClick: (item, mods, visibleKeys) => {
        const outcome = resolveRowClick(visibleKeys, { selection: picked, anchor }, item.key, mods);
        // Selection never opens a session or discards a form.
        select(outcome.connect ? [item.key] : outcome.selection, outcome.anchor);
        return false;
      },
      onRowActivate: connect,
      onGroupContextMenu: (event, group) => {
        // The ungrouped bucket has nothing to rename or colour: just its sort.
        if (group === null) showGroupSortMenu({ x: event.clientX, y: event.clientY }, UNGROUPED_GROUP, announce);
        else showGroupContextMenu(event, group, announce);
      },
    });
    if (table) {
      const visible = new Set(Array.from(list.querySelectorAll<HTMLElement>('[data-key]'), row => row.dataset.key));
      picked = picked.filter(key => visible.has(key));
      const columns = document.createElement('div');
      columns.className = 'library-head';
      for (const text of [L('名称', 'Name'), L('地址', 'Address'), L('分组', 'Group'), L('状态', 'Status')]) {
        const cell = document.createElement('span');
        cell.textContent = text;
        columns.append(cell);
      }
      list.prepend(columns);
    }
    list.scrollTop = scrollTop;
    updateWorkspaceButton();
  };

  // ── Right pane renderers ──

  /** The centred column the detail renderers fill. */
  let body: HTMLElement = right;

  const header = (title: string, subtitle: string, buttons: HTMLElement[], kind?: ConnectionItem['type']): HTMLElement => {
    const el = document.createElement('div');
    el.className = 'hcm-detail-header';
    if (kind) {
      const tile = document.createElement('div');
      tile.className = `hcm-detail-icon hcm-detail-icon-${kind}`;
      tile.innerHTML = icon(kind === 'jumpserver' ? 'jumpserver' : 'ssh');
      el.appendChild(tile);
    }
    const text = document.createElement('div');
    text.className = 'hcm-detail-title';
    text.innerHTML = `<div class="hcm-detail-name">${escapeHtml(title)}</div>`
      + (subtitle ? `<div class="hcm-detail-sub">${escapeHtml(subtitle)}</div>` : '');
    const btns = document.createElement('div');
    btns.className = 'hcm-detail-actions';
    btns.append(...buttons);
    el.append(text, btns);
    return el;
  };

  const deleteKeys = (keys: string[]): void => {
    void handleDeleteConnections(keys, () => {
      // The re-render prunes the deleted keys out of the selection.
      form = null;
      shownKey = '';
      announce();
    });
  };

  /** When this connection was last opened, from the recent list (same host/port/user). */
  const lastUsedLabel = (config: SSHConnectionConfig): string => {
    const recent = loadRecentConnections();
    const index = recent.findIndex((r) => r.host === config.host && (r.port || 22) === (config.port || 22) && r.username === config.username);
    if (index < 0) return '';
    return index === 0 ? L('最近一次连接', 'Most recently used') : L(`最近连接第 ${index + 1} 位`, `#${index + 1} in recent connections`);
  };

  const factList = (): { el: HTMLElement; add: (label: string, value: string) => void } => {
    const el = document.createElement('div');
    el.className = 'hcm-facts';
    const add = (label: string, value: string): void => {
      if (!value) return;
      const row = document.createElement('div');
      row.className = 'hcm-fact';
      const name = document.createElement('span');
      name.className = 'hcm-fact-label';
      name.textContent = label;
      const text = document.createElement('span');
      text.className = 'hcm-fact-value';
      text.textContent = value;
      row.append(name, text);
      el.appendChild(row);
    };
    return { el, add };
  };

  const authLabel = (config: SSHConnectionConfig): string => {
    if (config.authMethod === 'password') return L('密码', 'Password');
    if (config.usesDesktopKeyLadder) return L('SSH Agent / 默认密钥', 'SSH agent / default keys');
    return L('私钥', 'Private key');
  };

  const showSsh = (item: ConnectionItem): void => {
    const config = item.raw as SSHConnectionConfig;
    const address = `${config.username}@${config.host}:${config.port || 22}`;
    if (editing) {
      body.appendChild(header(item.name, L('编辑连接', 'Edit connection'), [
        button(L('取消', 'Cancel'), () => { void setEditing(false); }),
      ], 'ssh'));
      const embedded = createEmbeddedSSHForm(config, (saved) => {
        // A rename moves the key; keep the saved connection selected.
        picked = [sshKey(saved.name)];
        anchor = picked[0];
        shown = picked[0];
        editing = false;
        form = null;
        shownKey = '';
        announce();
      });
      form = embedded;
      body.appendChild(embedded.el);
      return;
    }

    body.appendChild(header(item.name, address, [
      button(item.sessions?.length ? L('切换会话', 'Switch session') : t('sshConnectBtn'), () => connect(item), 'primary'),
      ...(item.sessions?.length ? [button(L('新会话', 'New session'), () => connect(item, true))] : []),
      button(t('homeEditConnection'), () => { void setEditing(true); }),
      iconButton(MORE_ICON, L('更多', 'More'), (el) => {
        showActionMenu(el, [
          {
            label: L('复制为新连接', 'Duplicate'),
            onPick: () => {
              const copy: SSHConnectionConfig = { ...config, serverConnectionId: undefined, name: `${config.name} ${L('副本', 'copy')}` };
              void open(null, { draft: { prefill: copy } });
            },
          },
          { label: t('sshDeleteConnection'), danger: true, onPick: () => deleteKeys([item.key]) },
        ]);
      }),
    ], 'ssh'));
    const facts = factList();
    facts.add(L('主机', 'Host'), config.host);
    facts.add(L('端口', 'Port'), String(config.port || 22));
    facts.add(L('用户', 'User'), config.username);
    facts.add(L('认证', 'Auth'), authLabel(config));
    facts.add(L('分组', 'Group'), visibleGroupName(loadGroupMap()[item.key]) ?? t('homeGroupUngrouped'));
    if (config.proxyType && config.proxyHost) {
      facts.add(L('代理', 'Proxy'), `${config.proxyType.toUpperCase()} ${config.proxyHost}${config.proxyPort ? `:${config.proxyPort}` : ''}`);
    }
    facts.add(L('最近使用', 'Last used'), lastUsedLabel(config));
    body.appendChild(facts.el);
    if (supportsConnectionWorkflow) {
      const actions = document.createElement('div');
      actions.className = 'hcm-session-actions';
      const sessions = item.sessions ?? [];
      actions.appendChild(tip(sessions.length ? L('已连接', 'Connected') : L('当前窗口无活动会话', 'No active session in this window')));
      if (item.attempt) actions.appendChild(button(item.attempt.label, item.attempt.focus));
      for (const session of sessions) actions.appendChild(button(session.label, session.focus));
      body.appendChild(actions);
      const notes = button(L('主机备忘与 AI 记忆', 'Host notes and AI memory'), () => {
        void import('./connection-memory-dialog').then(m => m.openConnectionMemory(config));
      });
      body.appendChild(notes);
      body.appendChild(tip(L('同一主机和端口的不同账号共用备忘。', 'Accounts on the same host and port share notes.')));
    }
  };

  const tip = (text: string): HTMLElement => {
    const el = document.createElement('div');
    el.className = 'hcm-tip';
    el.textContent = text;
    return el;
  };

  const showNewSsh = (prefill?: SSHConnectionConfig): void => {
    body.appendChild(header(
      prefill ? L('复制连接', 'Duplicate connection') : L('新建 SSH 连接', 'New SSH connection'),
      L('填写后保存，连接会出现在左侧列表里', 'Save it and it appears in the list on the left'),
      [button(L('取消', 'Cancel'), () => { void open(null); })],
    ));
    const embedded = createEmbeddedSSHForm(prefill, (saved) => {
      picked = [sshKey(saved.name)];
      anchor = picked[0];
      shown = picked[0];
      draft = null;
      form = null;
      shownKey = '';
      announce();
    });
    form = embedded;
    body.appendChild(embedded.el);
    requestAnimationFrame(() => embedded.el.querySelector<HTMLInputElement>('input')?.focus());
  };

  const showJumpServer = (item: ConnectionItem): void => {
    const config = item.raw as JumpServerConfig;
    body.appendChild(header(item.name, `${config.username}@${config.sshHost}:${config.sshPort}`, [
      button(t('sshConnectBtn'), () => connect(item), 'primary'),
      button(t('homeEditConnection'), () => editConnection(item, announce)),
      iconButton(MORE_ICON, L('更多', 'More'), (el) => {
        showActionMenu(el, [{ label: t('sshDeleteConnection'), danger: true, onPick: () => deleteKeys([item.key]) }]);
      }),
    ], 'jumpserver'));
    const facts = factList();
    facts.add('API', config.baseUrl);
    facts.add(L('用户', 'User'), config.username);
    facts.add(L('认证', 'Auth'), config.authMethod === 'token' ? 'Token' : L('密码', 'Password'));
    facts.add(L('分组', 'Group'), visibleGroupName(loadGroupMap()[item.key]) ?? t('homeGroupUngrouped'));
    body.appendChild(facts.el);

    const history = getJSAssetHistoryByFrequency(config.name).slice(0, 8);
    if (history.length > 0) {
      const title = document.createElement('div');
      title.className = 'hcm-section-title';
      title.textContent = L('常用资产（单击连接）', 'Frequent assets (click to connect)');
      body.appendChild(title);
      const box = document.createElement('div');
      box.className = 'hcm-assets';
      for (const entry of history) box.appendChild(createAssetHistoryRow(entry, config));
      body.appendChild(box);
    }
  };

  const renderDetail = (): void => {
    if (library && browsing() !== root.classList.contains('library-open')) renderList();
    const key = draft ? `draft:${draft.prefill?.name ?? ''}` : `${editing ? 'edit:' : ''}${shown ?? ''}`;
    // Re-rendering the same form would throw away what is being typed.
    if (key === shownKey && form) return;
    shownKey = key;
    form = null;
    const item = shown ? itemFor(shown) : undefined;
    if (!draft && !item && refreshOverview && startContent.parentElement === right) {
      refreshOverview();
      return;
    }
    right.replaceChildren();
    right.scrollTop = 0;

    const atHome = !draft && !item;
    homeNav.classList.toggle('active', atHome);
    homeNav.setAttribute('aria-current', atHome ? 'page' : 'false');
    if (atHome) {
      right.appendChild(startContent);
      // The start lists render by id, so they can only be refreshed while attached.
      if (refreshOverview) refreshOverview();
      else renderStartLists('');
      return;
    }

    body = document.createElement('div');
    body.className = 'hcm-detail-body';
    right.appendChild(body);
    // Back to the start content (the same as "Home" in the list).
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'hcm-back';
    back.innerHTML = `${icon('chevronLeft')}<span>${escapeHtml(L('返回', 'Back'))}</span>`;
    back.onclick = () => { void open(null); };
    body.appendChild(back);
    if (draft) showNewSsh(draft.prefill);
    else if (item?.type === 'ssh') showSsh(item);
    else if (item?.type === 'jumpserver') showJumpServer(item);
  };

  const render = (): void => {
    picked = pruneSelection(picked, items().map((i) => i.key));
    if (anchor && !picked.includes(anchor) && !items().some((i) => i.key === anchor)) anchor = null;
    if (shown && !items().some((i) => i.key === shown)) { shown = null; editing = false; }
    renderList();
    renderDetail();
  };

  // ── Wiring ──

  if (!supportsConnectionWorkflow) searchInput.addEventListener('input', renderList);
  searchInput.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (supportsConnectionWorkflow) {
      if (e.key === 'Escape') searchInput.dispatchEvent(new CustomEvent('filter-connections', { detail: '' }));
      return;
    }
    if (e.key === 'Escape') { searchInput.value = ''; renderList(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); list.focus(); moveCursor(1); }
  });
  homeNav.onclick = () => { if (browsing()) choose('all'); else void open(null); };

  /** Arrow keys walk the visible rows; Enter connects the selected one. */
  const visibleRowKeys = (): string[] =>
    Array.from(root.querySelectorAll<HTMLElement>('.hcm-list .home-side-row[data-key]')).map((r) => r.dataset.key!);
  const moveCursor = (step: number): void => {
    const keys = visibleRowKeys();
    if (keys.length === 0) return;
    const current = picked.length === 1 ? keys.indexOf(picked[0]) : -1;
    const next = keys[Math.max(0, Math.min(keys.length - 1, current < 0 ? (step > 0 ? 0 : keys.length - 1) : current + step))];
    select([next], next);
    root.querySelector<HTMLElement>(`.hcm-list .home-side-row[data-key="${CSS.escape(next)}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  list.addEventListener('keydown', (e) => {
    if (e.isComposing || e.target !== list) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveCursor(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter' && picked.length === 1) {
      const item = itemFor(picked[0]);
      if (item && visibleRowKeys().includes(item.key)) { e.preventDefault(); connect(item, e.shiftKey); }
    } else if (e.key === 'Escape' && picked.length > 0) {
      select([], null);
    }
  });

  attachConnectionDrag(list, {
    ignoreSelector: 'button',
    getSelection: () => [...picked],
    dragLabel: (count) => L(`${count} 个连接`, `${count} connection${count === 1 ? '' : 's'}`),
    onDrop: (group, keys) => moveKeys(keys, group),
  });

  // A favourite or recent connection's pencil opens the same form as "edit" here.
  setStartEditDelegate((item) => {
    if (item.type === 'ssh') void open(item.key, { edit: true });
    else editConnection(item, announce);
  });

  mounted = { root, refresh: render };
  render();
  return root;
}
