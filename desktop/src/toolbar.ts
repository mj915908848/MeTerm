import { renderHostNavigator } from './terminal-hosts';
import { shortcutLabel } from './shortcuts';
/**
 * toolbar.ts — Toolbar rendering and Windows app menu
 *
 * Extracted from main.ts. Contains:
 * - renderToolbarActions()
 * - showWindowsToolbarMenu()
 * - setupToolbarDrag()
 * - WIN_ICON_* constants
 */

import { renderTerminalTools, type ToolButtons } from './terminal-tools';
import { TabManager } from './tabs';
import { icon } from './icons';
import { t } from './i18n';
import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { confirmSystem, showInfoSystem, requestQuitWithConfirm } from './window-lifecycle';
import { updateSSHHomeView, exportConnectionsToFile, formatSSHExportResult, importConnectionsFromJSON } from './ssh';
import { showHomeView, showGalleryView, openSettings } from './view-manager';
import { createNewSession, duplicateSession, closeAllSessions, createNewWindowNearCurrent } from './session-actions';
import { renderTabs } from './tab-renderer';
import { sshConfigMap, jumpServerConfigMap, settings, isHomeView, isGalleryView, isWindowsPlatform, isMacPlatform, supportsConnectionWorkflow, activeJumpServers } from './app-state';
import { toggleJumpServerPanel, isJumpServerPanelOpen, showJsConnectionContextMenu } from './jumpserver-panel';
import { DrawerManager } from './drawer';
import { AICapsuleManager } from './ai-capsule';
import { toggleFileManager, isFileManagerOpen } from './file-manager-toggle';
import { ServerInfoPanel, hasRemoteServerInfo } from './server-info-panel';
import { isQuickSwitcherOpen, toggleQuickSwitcher } from './quick-switcher';
import appIconUrl from '../src-tauri/icons/icon.svg';

/** Platforms that need custom window controls (no native overlay titlebar). */
const needsCustomControls = isWindowsPlatform;

// ── Always-on-top state ──

let isAlwaysOnTop = false;

// Re-render the toolbar when the AI chat side panel opens / minimizes / closes
// from anywhere — the panel's own ✕ and − buttons, Esc in the AI bar, the
// history popup, auto-open on connect — so the agent button's active state can
// never go stale. The announcement is dispatched by ai-capsule-chat-ops.ts on
// every state change. Registered once, lazily, from renderToolbarActions.
// (The JumpServer button is kept in sync the same way, by the panel calling
// renderToolbarActions directly — see jumpserver-panel.ts.)
let _aiChatToggleHooked = false;

async function toggleAlwaysOnTop(): Promise<void> {
  const win = getCurrentWindow();
  isAlwaysOnTop = !isAlwaysOnTop;
  await win.setAlwaysOnTop(isAlwaysOnTop);
  renderToolbarActions();
}

/** Get current always-on-top state. */
export function getAlwaysOnTop(): boolean {
  return isAlwaysOnTop;
}

// ── DOM elements (lazily cached) ──

let _toolbarLeftEl: HTMLDivElement | null = null;
let _toolbarRightEl: HTMLDivElement | null = null;

function getToolbarLeftEl(): HTMLDivElement {
  if (!_toolbarLeftEl) _toolbarLeftEl = document.getElementById('window-toolbar-left') as HTMLDivElement;
  return _toolbarLeftEl;
}

function getToolbarRightEl(): HTMLDivElement {
  if (!_toolbarRightEl) _toolbarRightEl = document.getElementById('window-toolbar-right') as HTMLDivElement;
  return _toolbarRightEl;
}

// ── Late-bound callbacks ──

let _showShellContextMenu: (e: MouseEvent, anchor?: HTMLElement) => void = () => {};

export function setToolbarCallbacks(cbs: {
  showShellContextMenu: (e: MouseEvent, anchor?: HTMLElement) => void;
}): void {
  _showShellContextMenu = cbs.showShellContextMenu;
}

// ── SVG icons for Windows title-bar window controls ──

export const WIN_ICON_MINIMIZE = '<svg width="10" height="1" viewBox="0 0 10 1" aria-hidden="true"><rect width="10" height="1" fill="currentColor"/></svg>';
export const WIN_ICON_MAXIMIZE = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="0.6" y="0.6" width="8.8" height="8.8" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';
export const WIN_ICON_RESTORE  = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="2.6" y="0.6" width="6.8" height="6.8" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M0.6 2.6v6.8h6.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
export const WIN_ICON_CLOSE    = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1 9 9M9 1 1 9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>';

// ── Windows toolbar menu ──

export function showWindowsToolbarMenu(anchor: HTMLElement): void {
  const existing = document.getElementById('app-toolbar-menu');
  if (existing) {
    existing.remove();
  }

  const menu = document.createElement('div');
  menu.id = 'app-toolbar-menu';
  menu.className = 'custom-context-menu app-toolbar-menu';

  const addItem = (label: string, onClick: () => void | Promise<void>, disabled = false): void => {
    const item = document.createElement('button');
    item.className = 'custom-context-menu-item';
    item.type = 'button';
    item.textContent = label;
    item.disabled = disabled;
    item.onclick = () => {
      cleanup();
      void onClick();
    };
    menu.appendChild(item);
  };

  const addDivider = (): void => {
    menu.appendChild(document.createElement('div')).className = 'custom-context-menu-divider';
  };

  const addCheckItem = (label: string, checked: boolean, onClick: () => void | Promise<void>): HTMLButtonElement => {
    const item = document.createElement('button');
    item.className = 'custom-context-menu-item';
    item.type = 'button';
    item.textContent = checked ? `✓ ${label}` : `    ${label}`;
    item.onclick = () => {
      cleanup();
      void onClick();
    };
    menu.appendChild(item);
    return item;
  };

  addItem(t('appMenuNewWindow'), async () => {
    await createNewWindowNearCurrent();
  });
  addItem(t('contextMenuHome'), () => {
    showHomeView();
    renderTabs();
  });
  addItem(t('newTerminal'), async () => {
    await createNewSession();
  });
  addItem(t('settings'), () => {
    openSettings();
  });
  addDivider();
  addItem(
    t('appMenuImportConnections'),
    async () => {
      const filePath = await openDialog({
        multiple: false,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (filePath) {
        try {
          const json = await readTextFile(filePath as string);
          const result = await importConnectionsFromJSON(json);
          updateSSHHomeView();
          await showInfoSystem(`${result.count} ${t('sshImportCount')}`, t('sshImportSuccess'));
        } catch {
          await showInfoSystem(t('sshImportInvalidFormat'), t('sshImportFailed'));
        }
      }
    },
  );
  addItem(
    t('appMenuExportConnections'),
    async () => {
      try {
        const result = await exportConnectionsToFile();
        if (result === undefined) {
          await showInfoSystem(t('sshNoConnectionsToExport'), t('appName'));
          return;
        }
        if (result) {
          await showInfoSystem(formatSSHExportResult(result), t('sshExportSuccess'));
        }
      } catch {
        await showInfoSystem(t('sshExportFailed'), t('appName'));
      }
    },
  );
  addItem(
    t('appMenuCloseAllSessions'),
    async () => {
      if (TabManager.tabs.length === 0) return;
      const confirmed = await confirmSystem(t('confirmCloseAllSessions'));
      if (!confirmed) return;
      await closeAllSessions();
    },
    TabManager.tabs.length === 0,
  );
  addDivider();
  addItem(t('appMenuCloseWindow'), async () => {
    // Trigger window close request (will go through hide-to-tray logic)
    await emit('window-close-requested', { target_window: getCurrentWindow().label });
  });
  addItem(t('appMenuQuit'), async () => {
    await requestQuitWithConfirm();
  });

  document.body.appendChild(menu);

  const rect = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(6, rect.left)}px`;
  menu.style.top = `${rect.bottom + 6}px`;

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const menuRect = menu.getBoundingClientRect();
  if (menuRect.right > viewportWidth - 6) {
    menu.style.left = `${Math.max(6, viewportWidth - menuRect.width - 6)}px`;
  }
  if (menuRect.bottom > viewportHeight - 6) {
    menu.style.top = `${Math.max(6, rect.top - menuRect.height - 6)}px`;
  }

  const onPointerDown = (event: MouseEvent): void => {
    const target = event.target as Node | null;
    if (!target) return;
    if (menu.contains(target) || anchor.contains(target)) return;
    cleanup();
  };

  const cleanup = (): void => {
    menu.remove();
    document.removeEventListener('mousedown', onPointerDown, true);
    window.removeEventListener('blur', cleanup);
  };

  window.addEventListener('blur', cleanup);
  requestAnimationFrame(() => {
    document.addEventListener('mousedown', onPointerDown, true);
  });
}

// ── Main toolbar rendering ──

export function renderToolbarActions(): void {
  if (!_aiChatToggleHooked) {
    _aiChatToggleHooked = true;
    if (supportsConnectionWorkflow) {
      const refresh = () => queueMicrotask(renderToolbarActions);
      window.addEventListener('meterm-server-conn-updated', refresh);
      document.addEventListener('file-panel-toggled', refresh);
    }
    document.addEventListener('ai-chat-toggled', () => renderToolbarActions());
  }

  const toolbarLeftEl = getToolbarLeftEl();
  const toolbarRightEl = getToolbarRightEl();

  toolbarLeftEl.innerHTML = '';
  toolbarRightEl.innerHTML = '';

  // On Windows/Linux: show app icon as the leftmost element in the toolbar.
  // Clicking it opens the app menu (same as the ≡ button).
  if (needsCustomControls) {
    const appIconBtn = document.createElement('button');
    appIconBtn.className = 'toolbar-app-icon-btn';
    appIconBtn.type = 'button';
    appIconBtn.title = t('appMenuTitle');
    appIconBtn.innerHTML = `<img class="toolbar-app-icon-img" src="${appIconUrl}" alt="App" />`;
    appIconBtn.onclick = (event) => {
      event.stopPropagation();
      showWindowsToolbarMenu(appIconBtn);
    };
    toolbarLeftEl.appendChild(appIconBtn);
  }

  // Back to the home view. Sits first in the row because it switches what the
  // window shows — the same job the gallery button does further along, and the
  // only way back to the connection manager while a terminal is open.
  const homeViewBtn = document.createElement('button');
  homeViewBtn.className = `toolbar-action-btn home-toggle-btn${isHomeView ? ' active' : ''}`;
  homeViewBtn.type = 'button';
  homeViewBtn.title = t('toolbarHome');
  homeViewBtn.innerHTML = `<span class="tab-icon">${icon('home')}</span>`;
  homeViewBtn.onclick = () => {
    showHomeView();
    renderTabs();
  };
  toolbarLeftEl.appendChild(homeViewBtn);

  // Connection quick switcher — second in the row, directly after the home
  // button (asked for in v0.2.18): both are "take me somewhere else in the app"
  // entries, so they stay adjacent. Session-scoped tools follow.
  const connBtn = document.createElement('button');
  connBtn.className = `toolbar-action-btn conn-toggle-btn${isQuickSwitcherOpen() ? ' active' : ''}`;
  connBtn.type = 'button';
  connBtn.title = `${t('connectionsWindowTitle')} (${isMacPlatform ? '⌘⇧O' : 'Ctrl+Shift+O'})`;
  connBtn.innerHTML = `<span class="tab-icon"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg></span>`;
  connBtn.onclick = () => { toggleQuickSwitcher(); };
  if (isMacPlatform || isWindowsPlatform) {
    connBtn.title = t('globalSearch') + ' (' + shortcutLabel('search', settings?.shortcuts, isMacPlatform) + ')';
    connBtn.setAttribute('aria-label', connBtn.title);
    connBtn.dataset.key = shortcutLabel('search', settings?.shortcuts, isMacPlatform);
    if (!isHomeView) toolbarRightEl.appendChild(connBtn);
  } else toolbarLeftEl.appendChild(connBtn);

  if (isMacPlatform || isWindowsPlatform) {
    const spaces = document.createElement('button');
    spaces.type = 'button';
    spaces.className = 'toolbar-action-btn';
    spaces.title = t('wsTitle') + ' (' + shortcutLabel('workspaces', settings?.shortcuts, isMacPlatform) + ')';
    spaces.setAttribute('aria-label', spaces.title);
    spaces.innerHTML = '<span class="tab-icon"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M6 8h12M6 12h12M6 16h8"/></svg></span>';
    spaces.onclick = () => { void import('./workspaces').then(m => m.openWorkspaces()); };
    toolbarLeftEl.appendChild(spaces);
  }

  // Session-scoped buttons: the server-info panel and the file manager both need
  // an active terminal.
  const hasActiveSession = TabManager.tabs.length > 0 && !isHomeView && !isGalleryView;

  const tools: ToolButtons = {};
  if (supportsConnectionWorkflow) renderHostNavigator(toolbarLeftEl, hasActiveSession);
  const siSessionId = TabManager.getActiveSessionId() ?? null;
  if (hasActiveSession && hasRemoteServerInfo(siSessionId)) {
    const siBtn = document.createElement('button');
    siBtn.className = `toolbar-action-btn server-info-toggle-btn${ServerInfoPanel.isOpen() ? ' active' : ''}`;
    siBtn.type = 'button';
    siBtn.title = t('serverInfoToggle');
    siBtn.innerHTML = `<span class="tab-icon"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><line x1="7" y1="7.5" x2="7.01" y2="7.5"/><line x1="7" y1="16.5" x2="7.01" y2="16.5"/></svg></span>`;
    siBtn.onclick = () => { ServerInfoPanel.toggle(); };
    if (supportsConnectionWorkflow) tools.monitor = siBtn;
    else toolbarLeftEl.appendChild(siBtn);
  }

  // File manager toggle button — only when tabs exist and not in home/gallery view
  if (hasActiveSession) {
    const activeSessionId = TabManager.getActiveSessionId();
    const hasFm = activeSessionId && DrawerManager.has(activeSessionId);
    if (hasFm) {
      const fmBtn = document.createElement('button');
      fmBtn.className = `toolbar-action-btn ${isFileManagerOpen(activeSessionId) ? 'active' : ''}`;
      fmBtn.type = 'button';
      fmBtn.title = t('fileManager');
      fmBtn.innerHTML = `<span class="tab-icon"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/><line x1="12.2" y1="9" x2="17.8" y2="9"/><line x1="12.2" y1="12.5" x2="17.8" y2="12.5"/><line x1="12.2" y1="16" x2="17.8" y2="16"/></svg></span>`;
      fmBtn.onclick = () => {
        toggleFileManager(activeSessionId, supportsConnectionWorkflow ? 'rail' : 'external');
      };
      if (supportsConnectionWorkflow) tools.files = fmBtn;
      else toolbarLeftEl.appendChild(fmBtn);
    }
  }

  if (settings?.enableThumbnail !== false) {
    const galleryBtn = document.createElement('button');
    galleryBtn.className = `toolbar-action-btn ${isGalleryView ? 'active' : ''}`;
    galleryBtn.type = 'button';
    galleryBtn.title = t('sessionsGallery');
    galleryBtn.innerHTML = `<span class="tab-icon">${icon('gallery')}</span>`;
    galleryBtn.onclick = () => {
      showGalleryView();
      renderTabs();
    };
    toolbarLeftEl.appendChild(galleryBtn);
  }

  const newBtn = document.createElement('button');
  newBtn.className = 'toolbar-action-btn';
  newBtn.type = 'button';
  const duplicateId = supportsConnectionWorkflow && hasActiveSession && siSessionId
    && (sshConfigMap.has(siSessionId) || jumpServerConfigMap.has(siSessionId)) ? siSessionId : null;
  newBtn.title = duplicateId
    ? t('openAnotherSession') + ' (' + shortcutLabel('duplicate', settings.shortcuts, isMacPlatform) + ')'
    : t('newTerminal');
  newBtn.innerHTML = `<span class="tab-icon">${icon('plus')}</span>`;
  newBtn.onclick = async () => {
    if (duplicateId) await duplicateSession(duplicateId);
    else await createNewSession();
  };
  newBtn.addEventListener('contextmenu', (e) => {
    _showShellContextMenu(e, newBtn);
  });
  toolbarLeftEl.appendChild(newBtn);

  // JumpServer asset browser button — only visible when authenticated JS connections exist
  if (activeJumpServers.size > 0) {
    const jsBtn = document.createElement('button');
    jsBtn.className = `toolbar-icon-btn${isJumpServerPanelOpen() ? ' active' : ''}`;
    jsBtn.type = 'button';
    jsBtn.title = 'JumpServer';
    jsBtn.innerHTML = `<span class="tab-icon">${icon('jumpserver')}</span>`;
    // 统一交互：左键永远弹 dropdown（即使只有一个连接），让"退出登录"
    // 入口在每项末尾的 ⋯ 按钮稳定可见。
    jsBtn.onclick = () => showJumpServerDropdown(jsBtn);
    toolbarRightEl.appendChild(jsBtn);
  }

  // AI agent button — toggles the AI chat side panel for the active session.
  // Only shown when a terminal tab is
  // active (the AI capsule is session-scoped).
  if (TabManager.tabs.length > 0 && !isHomeView && !isGalleryView) {
    const agentSessionId = TabManager.getActiveSessionId();
    if (agentSessionId) {
      const chatOpen = AICapsuleManager.isChatSidebarOpen(agentSessionId);
      const agentBtn = document.createElement('button');
      agentBtn.className = `toolbar-icon-btn ai-agent-btn${chatOpen ? ' active' : ''}`;
      agentBtn.type = 'button';
      agentBtn.title = t('toolbarAiAgent');
      agentBtn.innerHTML = supportsConnectionWorkflow
        ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="m10 4 2.4 6.6L19 13l-6.6 2.4L10 22l-2.4-6.6L1 13l6.6-2.4zM19 1v7m-3.5-3.5h7"/></svg>'
        : '<span class="ai-agent-text">AI</span>';
      agentBtn.onclick = () => {
        // Every open/minimize/close of the chat panel announces
        // 'ai-chat-toggled' from the ops layer (see ai-capsule-chat-ops.ts), so
        // the button repaints through the listener registered above — including
        // when the panel is closed from its own header ✕ or by Esc.
        AICapsuleManager.toggleChatSidebar(agentSessionId);
      };
      if (supportsConnectionWorkflow) tools.ai = agentBtn;
      else toolbarRightEl.appendChild(agentBtn);
    }
  }

  // Always-on-top (pin) button: only show when there are terminal tabs
  if (TabManager.tabs.length > 0) {
    const aotBtn = document.createElement('button');
    aotBtn.className = `toolbar-icon-btn always-on-top-btn${isAlwaysOnTop ? ' active' : ''}`;
    aotBtn.type = 'button';
    aotBtn.title = isAlwaysOnTop ? t('toolbarUnpinFromTop') : t('toolbarAlwaysOnTop');
    aotBtn.innerHTML = `<span class="tab-icon">${icon('pin')}</span>`;
    aotBtn.onclick = () => { void toggleAlwaysOnTop(); };
    toolbarRightEl.appendChild(aotBtn);
  }

  if (supportsConnectionWorkflow) {
    const gear = document.createElement('button');
    gear.className = 'toolbar-action-btn settings-action';
    gear.type = 'button';
    gear.title = t('settings');
    gear.innerHTML = `<span class="tab-icon">${icon('settings')}</span>`;
    gear.onclick = () => openSettings();
    if (hasActiveSession) tools.settings = gear;
    else toolbarRightEl.appendChild(gear);
  }

  if (needsCustomControls) {
    // Visual separator between app buttons and OS window controls
    const sep = document.createElement('div');
    sep.className = 'win-controls-separator';
    toolbarRightEl.appendChild(sep);

    // Minimize
    const minBtn = document.createElement('button');
    minBtn.className = 'win-control-btn win-minimize-btn';
    minBtn.type = 'button';
    minBtn.title = t('windowMinimize');
    minBtn.innerHTML = WIN_ICON_MINIMIZE;
    minBtn.onclick = () => { void getCurrentWindow().minimize(); };
    toolbarRightEl.appendChild(minBtn);

    // Maximize / Restore — icon is updated by the resize listener
    const maxBtn = document.createElement('button');
    maxBtn.className = 'win-control-btn win-maximize-btn';
    maxBtn.type = 'button';
    maxBtn.innerHTML = WIN_ICON_MAXIMIZE;
    maxBtn.onclick = async () => {
      const isMax = await getCurrentWindow().isMaximized();
      if (isMax) {
        void getCurrentWindow().unmaximize();
      } else {
        void getCurrentWindow().maximize();
      }
    };
    toolbarRightEl.appendChild(maxBtn);
    // Sync icon to current maximize state immediately
    void getCurrentWindow().isMaximized().then((isMax) => {
      maxBtn.innerHTML = isMax ? WIN_ICON_RESTORE : WIN_ICON_MAXIMIZE;
      maxBtn.title = isMax ? t('windowRestore') : t('windowMaximize');
    });

    // Close — goes through the existing confirmation-dialog flow
    const closeBtn = document.createElement('button');
    closeBtn.className = 'win-control-btn win-close-btn';
    closeBtn.type = 'button';
    closeBtn.title = t('windowClose');
    closeBtn.innerHTML = WIN_ICON_CLOSE;
    closeBtn.onclick = () => { void getCurrentWindow().close(); };
    toolbarRightEl.appendChild(closeBtn);
  }
  renderTerminalTools(tools, renderToolbarActions);
}

// ── JumpServer dropdown (multiple connections) ──

function showJumpServerDropdown(anchor: HTMLElement): void {
  const existing = document.getElementById('js-dropdown-menu');
  if (existing) { existing.remove(); return; }

  const menu = document.createElement('div');
  menu.id = 'js-dropdown-menu';
  menu.className = 'custom-context-menu';

  for (const [name, config] of activeJumpServers) {
    const row = document.createElement('div');
    row.className = 'js-dropdown-item';

    const mainBtn = document.createElement('button');
    mainBtn.className = 'js-dropdown-item-main';
    mainBtn.type = 'button';
    mainBtn.textContent = name;
    mainBtn.onclick = () => {
      cleanup();
      toggleJumpServerPanel(config);
    };

    const actionsBtn = document.createElement('button');
    actionsBtn.className = 'js-dropdown-item-actions';
    actionsBtn.type = 'button';
    actionsBtn.title = t('jsItemActionsTitle');
    actionsBtn.setAttribute('aria-label', t('jsItemActionsTitle'));
    actionsBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg>';
    actionsBtn.onclick = (e) => {
      e.stopPropagation();
      const r = actionsBtn.getBoundingClientRect();
      // 不 cleanup dropdown：子菜单作为浮层叠在 dropdown 上方，
      // 保留服务列表作为操作上下文（标准父-子菜单交互）。
      showJsConnectionContextMenu(r.left, r.bottom + 4, config);
    };

    row.appendChild(mainBtn);
    row.appendChild(actionsBtn);

    // 右键作为高级快捷方式保留：行任意位置右键都能唤起菜单
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showJsConnectionContextMenu(e.clientX, e.clientY, config);
    });

    menu.appendChild(row);
  }

  document.body.appendChild(menu);

  const rect = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(6, rect.left)}px`;
  menu.style.top = `${rect.bottom + 6}px`;

  const menuRect = menu.getBoundingClientRect();
  if (menuRect.right > window.innerWidth - 6) {
    menu.style.left = `${Math.max(6, window.innerWidth - menuRect.width - 6)}px`;
  }
  if (menuRect.bottom > window.innerHeight - 6) {
    menu.style.top = `${Math.max(6, rect.top - menuRect.height - 6)}px`;
  }

  const onPointerDown = (event: MouseEvent): void => {
    const target = event.target as Node | null;
    if (!target) return;
    if (menu.contains(target) || anchor.contains(target)) return;
    // 子菜单（点 ⋯ 弹出）的点击不算 dropdown 外部 — 否则 dropdown 会
    // 在用户操作子菜单的瞬间消失，破坏父-子菜单层级。
    const subMenu = document.getElementById('js-connection-context-menu');
    if (subMenu && subMenu.contains(target)) return;
    cleanup();
  };

  const cleanup = (): void => {
    menu.remove();
    // dropdown 关闭时同步关闭可能残留的子菜单，避免悬空
    document.getElementById('js-connection-context-menu')?.remove();
    document.removeEventListener('mousedown', onPointerDown, true);
    document.removeEventListener('jumpserver-auth-changed', onAuthChanged);
    window.removeEventListener('blur', cleanup);
  };

  // 登出/认证状态变化 → dropdown 显示的列表已过期，关闭它（避免点击残留项）
  const onAuthChanged = (): void => cleanup();

  window.addEventListener('blur', cleanup);
  document.addEventListener('jumpserver-auth-changed', onAuthChanged);
  requestAnimationFrame(() => {
    document.addEventListener('mousedown', onPointerDown, true);
  });
}

// ── Toolbar drag ──

export function setupToolbarDrag(): void {
  const dragLayer = document.getElementById('window-toolbar-drag-layer');
  if (!dragLayer) return;
  dragLayer.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    void getCurrentWindow().startDragging();
  });
}
