/**
 * context-menu.ts — Context menus (tab, shell, terminal, form field)
 *
 * Extracted from main.ts. Contains:
 * - showTabContextMenu()
 * - showShellContextMenu()
 * - showCustomContextMenu()
 * - showEditableContextMenu()
 * - getAvailableShells() / cachedShells
 */

import { TabManager, type Tab } from './tabs';
import { TerminalRegistry } from './terminal';
import { findLeafById } from './split-pane';
import { StatusBar } from './status-bar';
import { t, getLanguage } from './i18n';
import { icon, type IconName } from './icons';
import { shortcutLabel, type Action } from './shortcuts';
import { buildFieldMenu, isFieldInputType } from './editable-menu-model';
import { invoke } from '@tauri-apps/api/core';
import { confirm } from '@tauri-apps/plugin-dialog';
import {
  readText as clipboardReadText,
  writeText as clipboardWriteText,
} from '@tauri-apps/plugin-clipboard-manager';
import { getSelection, performCopy, performPaste } from './clipboard-actions';
import { openTerminalSearch } from './terminal-search';
import { openSnippetPalette } from './snippets';
import { activateTab, showHomeView, openSettings, connectionLabelFor } from './view-manager';
import { duplicateSession, createNewSession, closeAllSessions } from './session-actions';
import { renderTabs } from './tab-renderer';
import {
  settings, isMacPlatform, supportsConnectionWorkflow, sshConfigMap,
} from './app-state';

// ── Shell info cache ──

interface ShellInfo {
  path: string;
  name: string;
  is_default: boolean;
}

let cachedShells: ShellInfo[] | null = null;

async function getAvailableShells(): Promise<ShellInfo[]> {
  if (cachedShells) return cachedShells;
  try {
    cachedShells = await invoke<ShellInfo[]>('list_available_shells');
  } catch {
    cachedShells = [];
  }
  return cachedShells;
}

/** Pre-cache shell list in background so context menu opens instantly. */
export function preloadShells(): void {
  void getAvailableShells();
}

/** Return the resolved default shell path from cached data (sync, best-effort). */
export function getDefaultShellPath(): string | undefined {
  if (!cachedShells) return undefined;
  const userDefault = settings.defaultShell;
  if (userDefault) return userDefault;
  return cachedShells.find((s) => s.is_default)?.path;
}

// ── Tab context menu ──

function sessionMenu(menu: HTMLElement) {
  menu.classList.add('session-menu');
  menu.setAttribute('role', 'menu');
  const addItem = (label: string, run: () => void, disabled = false, symbol?: IconName, action?: Action) => {
    const item = document.createElement('button');
    item.className = 'custom-context-menu-item';
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.disabled = disabled;
    const glyph = document.createElement('span');
    if (symbol) glyph.innerHTML = icon(symbol, 15);
    item.append(glyph, label);
    if (action) {
      const hint = document.createElement('kbd');
      hint.textContent = shortcutLabel(action, supportsConnectionWorkflow ? settings?.shortcuts : undefined, isMacPlatform);
      item.append(hint);
    }
    item.onclick = () => { dismiss(); run(); };
    menu.append(item);
  };
  const addDivider = () => {
    const divider = document.createElement('div');
    divider.className = 'custom-context-menu-divider';
    divider.setAttribute('role', 'separator');
    menu.append(divider);
  };
  const controller = new AbortController();
  const dismiss = () => { controller.abort(); menu.remove(); };
  function open() {
    const previous = document.activeElement;
    document.body.append(menu);
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.max(6, Math.min(rect.left, innerWidth - rect.width - 6)) + 'px';
    menu.style.top = Math.max(6, Math.min(rect.top, innerHeight - rect.height - 6)) + 'px';
    const opts = { signal: controller.signal, capture: true };
    window.addEventListener('blur', dismiss, { signal: controller.signal });
    document.addEventListener('pointerdown', e => {
      if (!menu.contains(e.target as Node)) dismiss();
    }, opts);
    document.addEventListener('keydown', e => {
      if (!menu.isConnected) { dismiss(); return; }
      if (e.isComposing || !['Escape', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab', 'Enter', ' '].includes(e.key)) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.key === 'Escape') {
        dismiss();
        if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
        return;
      }
      const items = Array.from(menu.querySelectorAll('button:enabled')) as HTMLButtonElement[];
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Enter' || e.key === ' ') { if (!e.repeat) items[current]?.click(); return; }
      const back = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
        : back && current < 1 ? items.length - 1 : (current + (back ? -1 : 1)) % items.length;
      items[next]?.focus();
    }, opts);
    menu.tabIndex = -1;
    menu.focus({ preventScroll: true });
  }
  return { addItem, addDivider, open };
}

export function showTabContextMenu(event: MouseEvent, tab: Tab, tabIndex: number): void {
  event.preventDefault();
  event.stopPropagation();

  const existing = document.getElementById('custom-context-menu');
  if (existing) existing.remove();

  const menu = document.createElement('div');
  menu.id = 'custom-context-menu';
  menu.className = 'custom-context-menu';
  menu.style.left = `${event.clientX}px`;
  menu.style.top = `${event.clientY}px`;

  const totalTabs = TabManager.tabs.length;

  const { addItem, addDivider, open } = sessionMenu(menu);
  const session = findLeafById(tab.splitRoot, tab.focusedPaneId)?.sessionId;
  const active = tab === TabManager.getActiveTab();
  addItem(session && !sshConfigMap.has(session) ? t('contextMenuNewTerminal') : t('tabMenuCloneTab'), () => {
    if (session) void duplicateSession(session);
  }, !session || session.startsWith('pending-'), 'panelsTopLeft', active ? 'duplicate' : undefined);
  addItem(t('tabMenuCopyTitle'), () => { void clipboardWriteText(tab.title); }, false, 'copy');

  const zh = getLanguage() === 'zh';
  if (tab.splitRoot.type === 'branch') {
    addItem(zh ? '移出当前分屏为独立标签' : 'Move pane to new tab', () => {
      const id = TabManager.extractPaneToNewTab(tab.id, tab.focusedPaneId);
      if (id) void activateTab(id);
    }, false, 'arrowUpRight');
  } else if (totalTabs > 1 && tab.status === 'connected') {
    const other = TabManager.tabs[tabIndex + 1] ?? TabManager.tabs[tabIndex - 1];
    if (other?.splitRoot.type === 'leaf' && other.status === 'connected') {
      const right = tabIndex + 1 < totalTabs;
      const adjacent = zh ? (right ? '与右侧标签' : '与左侧标签') : (right ? ' with next tab' : ' with previous tab');
      const join = (direction: 'horizontal' | 'vertical') => {
        const first = right ? tab : other;
        if (TabManager.joinTabs(first, right ? other : tab, direction)) void activateTab(first.id);
      };
      addItem(zh ? adjacent + '左右分屏' : 'Split side by side' + adjacent, () => join('horizontal'), false, 'columns');
      addItem(zh ? adjacent + '上下分屏' : 'Stack' + adjacent, () => join('vertical'), false, 'rows');
    }
  }
  addDivider();

  const closeTab = async (tabId: string) => {
    await TabManager.closeTab(tabId);
  };

  addItem(t('tabMenuCloseTab'), () => {
    void closeTab(tab.id).then(async () => {
      if (TabManager.activeTabId) {
        await activateTab(TabManager.activeTabId);
        const newActiveTab = TabManager.tabs.find(t => t.id === TabManager.activeTabId);
        if (newActiveTab) {
          const activeSessionId = TabManager.getActiveSessionId();
          StatusBar.setConnection(newActiveTab.status, connectionLabelFor(activeSessionId));
        }
      } else {
        showHomeView();
      }
      renderTabs();
    });
  }, false, 'x', active && tab.splitRoot.type === 'leaf' ? 'close' : undefined);

  if (totalTabs === 1) { open(); return; }
  addItem(t('tabMenuCloseOthers'), () => {
    const others = TabManager.tabs.filter((t) => t.id !== tab.id).map((t) => t.id);
    void (async () => {
      for (const id of others) await closeTab(id);
      TabManager.activate(tab.id);
      await activateTab(tab.id);
      renderTabs();
    })();
  });

  if (totalTabs > 2 && tabIndex > 0) addItem(t('tabMenuCloseLeft'), () => {
    const leftIds = TabManager.tabs.slice(0, tabIndex).map((t) => t.id);
    void (async () => {
      for (const id of leftIds) await closeTab(id);
      TabManager.activate(tab.id);
      await activateTab(tab.id);
      renderTabs();
    })();
  });

  if (totalTabs > 2 && tabIndex < totalTabs - 1) addItem(t('tabMenuCloseRight'), () => {
    const rightIds = TabManager.tabs.slice(tabIndex + 1).map((t) => t.id);
    void (async () => {
      for (const id of rightIds) await closeTab(id);
      TabManager.activate(tab.id);
      await activateTab(tab.id);
      renderTabs();
    })();
  });

  addDivider();

  addItem(t('tabMenuCloseAll'), () => {
    void closeAllSessions();
  });

  open();
}

// ── Shell selection context menu ──

export function showShellContextMenu(event: MouseEvent, anchor?: HTMLElement): void {
  event.preventDefault();
  event.stopPropagation();

  const existing = document.getElementById('shell-context-menu');
  if (existing) { existing.remove(); return; }

  const menu = document.createElement('div');
  menu.id = 'shell-context-menu';
  menu.className = 'custom-context-menu';

  // Position near anchor or mouse
  if (anchor) {
    const rect = anchor.getBoundingClientRect();
    menu.style.left = `${rect.left}px`;
    menu.style.top = `${rect.bottom + 4}px`;
  } else {
    menu.style.left = `${event.clientX}px`;
    menu.style.top = `${event.clientY}px`;
  }

  const cleanup = () => {
    menu.remove();
    document.removeEventListener('click', onClickOutside, true);
    window.removeEventListener('blur', cleanup);
  };
  const onClickOutside = (e: MouseEvent) => {
    if (!menu.contains(e.target as Node)) cleanup();
  };

  // Loading placeholder
  const loading = document.createElement('div');
  loading.className = 'custom-context-menu-item';
  loading.textContent = '...';
  loading.style.opacity = '0.5';
  menu.appendChild(loading);

  document.body.appendChild(menu);

  // Ensure menu doesn't go off-screen
  requestAnimationFrame(() => {
    const mr = menu.getBoundingClientRect();
    if (mr.right > window.innerWidth) menu.style.left = `${window.innerWidth - mr.width - 8}px`;
    if (mr.bottom > window.innerHeight) menu.style.top = `${window.innerHeight - mr.height - 8}px`;
  });

  setTimeout(() => {
    document.addEventListener('click', onClickOutside, true);
    window.addEventListener('blur', cleanup);
  }, 0);

  // Load shells and populate
  void getAvailableShells().then((shells) => {
    menu.innerHTML = '';
    if (shells.length === 0) {
      const item = document.createElement('div');
      item.className = 'custom-context-menu-item';
      item.textContent = t('noShellsFound');
      item.style.opacity = '0.5';
      menu.appendChild(item);
      return;
    }

    // Determine effective default: user setting overrides system default
    const userDefault = settings.defaultShell;
    const isDefault = (s: ShellInfo) => userDefault ? s.path === userDefault : s.is_default;
    const defaultShells = shells.filter(isDefault);
    const otherShells = shells.filter((s) => !isDefault(s));

    const addShellItem = (shell: ShellInfo, showBadge: boolean) => {
      const item = document.createElement('button');
      item.className = 'custom-context-menu-item';
      item.type = 'button';
      item.textContent = shell.name;
      if (showBadge) {
        const badge = document.createElement('span');
        badge.className = 'shell-default-badge';
        badge.textContent = t('defaultShell');
        item.appendChild(badge);
      }
      item.onclick = () => {
        cleanup();
        void createNewSession(shell.path);
      };
      menu.appendChild(item);
    };

    for (const shell of defaultShells) addShellItem(shell, true);
    if (defaultShells.length > 0 && otherShells.length > 0) {
      const sep = document.createElement('div');
      sep.className = 'custom-context-menu-divider';
      menu.appendChild(sep);
    }
    for (const shell of otherShells) addShellItem(shell, false);

    // Re-check position after content loaded
    requestAnimationFrame(() => {
      const mr = menu.getBoundingClientRect();
      if (mr.right > window.innerWidth) menu.style.left = `${window.innerWidth - mr.width - 8}px`;
      if (mr.bottom > window.innerHeight) menu.style.top = `${window.innerHeight - mr.height - 8}px`;
    });
  });
}

// ── Form fields: the app's own editing menu ──

export type EditableField = HTMLInputElement | HTMLTextAreaElement;

/**
 * The text field that owns this right-click, or null when the element is not one.
 *
 * xterm keeps a hidden textarea for keyboard input. It must never be mistaken for
 * a form field: that would replace the terminal's own menu (copy / paste / split /
 * close session) with the four text commands. `performPaste` excludes it for the
 * same reason.
 *
 * `<select>` is deliberately not a field here — the platform's own menu is the
 * only useful one for a dropdown, and the app has nothing to add to it.
 */
export function editableFieldAt(target: EventTarget | null): EditableField | null {
  if (target instanceof HTMLTextAreaElement) {
    return target.classList.contains('xterm-helper-textarea') ? null : target;
  }
  if (target instanceof HTMLInputElement && isFieldInputType(target.type)) return target;
  return null;
}

/**
 * The field's selection, or the caret at the end when the type has none.
 *
 * Every type this menu serves carries a selection, so the fallback is a guard
 * rather than a path: it keeps a field that reports no selection (a mock, an
 * engine that changes its mind) from turning into a thrown exception or a `NaN`
 * edit. Types that genuinely have no selection — `number`, the date pickers — are
 * not served at all; see `isFieldInputType`.
 */
function fieldSelection(field: EditableField): { start: number; end: number } {
  try {
    const start = field.selectionStart;
    const end = field.selectionEnd;
    if (typeof start === 'number' && typeof end === 'number') return { start, end };
  } catch {
    // Thrown by types that do not implement the selection API.
  }
  const end = field.value.length;
  return { start: end, end };
}

/**
 * Replace `range` with `text` and leave the caret after it.
 *
 * Mirrors what `performPaste` does for a field, but takes the range explicitly:
 * the menu button steals focus when it is pressed, so re-reading the selection at
 * that point would find nothing.
 */
function replaceFieldSelection(
  field: EditableField,
  range: { start: number; end: number },
  text: string,
): void {
  if (field.readOnly || field.disabled) return;
  // Focus first: setting a selection on a blurred field leaves no visible caret,
  // so the edit would look like it happened somewhere else.
  field.focus();
  field.value = field.value.slice(0, range.start) + text + field.value.slice(range.end);
  const caret = range.start + text.length;
  try {
    field.setSelectionRange(caret, caret);
  } catch {
    // Same unsupported types as above — the value still changed.
  }
  // Dialogs listen for `input` (the SSH port boxes sanitise their
  // digits there, and the dirty check reads the field), so a programmatic
  // `.value` write has to announce itself.
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Draw the app's own menu for a text field, replacing WKWebView's.
 *
 * Every entry is a plain field edit against the selection captured when the menu
 * opened: no WebKit menu means cut/copy/paste/select-all have to actually work
 * here, or the fix would cost the user functionality rather than restore it.
 */
export function showEditableContextMenu(event: MouseEvent, field: EditableField): void {
  event.preventDefault();
  event.stopPropagation();

  const existing = document.getElementById('custom-context-menu');
  if (existing) existing.remove();

  // Snapshot while the field still owns the selection: pressing a menu button
  // moves focus away from it.
  const range = fieldSelection(field);

  const menu = document.createElement('div');
  menu.id = 'custom-context-menu';
  menu.className = 'custom-context-menu';
  menu.style.left = `${event.clientX}px`;
  menu.style.top = `${event.clientY}px`;

  const items = buildFieldMenu({
    hasSelection: range.end > range.start,
    hasText: field.value.length > 0,
    editable: !field.readOnly && !field.disabled,
  });

  const cleanup = () => {
    menu.remove();
    document.removeEventListener('click', cleanup, true);
    window.removeEventListener('blur', cleanup);
  };

  for (const entry of items) {
    const item = document.createElement('button');
    item.className = 'custom-context-menu-item';
    item.type = 'button';
    item.textContent = t(entry.labelKey);
    item.disabled = entry.disabled;
    item.onclick = () => {
      cleanup();
      // A rejected clipboard call would otherwise surface as an unhandled
      // rejection — the window may simply not be granted the clipboard plugin.
      const failed = (error: unknown) => console.error('[context-menu] clipboard failed:', error);
      switch (entry.command) {
        case 'cut':
          void clipboardWriteText(field.value.slice(range.start, range.end))
            .then(() => replaceFieldSelection(field, range, ''))
            .catch(failed);
          break;
        case 'copy':
          void clipboardWriteText(field.value.slice(range.start, range.end)).catch(failed);
          break;
        case 'paste':
          void clipboardReadText()
            .then((text) => { if (text) replaceFieldSelection(field, range, text); })
            .catch(failed);
          break;
        case 'selectAll':
          field.focus();
          try {
            field.select();
          } catch {
            // Only reachable for a type with no selection at all, which this menu
            // does not serve (see `isFieldInputType`). Rewriting the value would
            // not select anything, so leave the field as it is.
          }
          break;
      }
    };
    menu.appendChild(item);
  }

  document.body.appendChild(menu);

  // Boundary detection
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const rect = menu.getBoundingClientRect();
  if (rect.right > viewportWidth) {
    menu.style.left = `${Math.max(6, viewportWidth - rect.width - 6)}px`;
  }
  if (rect.bottom > viewportHeight) {
    menu.style.top = `${Math.max(6, viewportHeight - rect.height - 6)}px`;
  }

  document.addEventListener('click', cleanup, true);
  window.addEventListener('blur', cleanup);
}

// ── Terminal context menu ──

export function showCustomContextMenu(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  // Text fields get the app's own cut/copy/paste/select-all menu. Letting them
  // keep WKWebView's puts a browser menu — Look Up, Translate, Inspect Element —
  // inside an app dialog, which is the complaint the connection window's menu
  // already answered.
  const field = editableFieldAt(target);
  if (field) {
    showEditableContextMenu(event, field);
    return;
  }
  // A dropdown keeps the native menu: there is nothing the app could add to it.
  if (target instanceof HTMLSelectElement) {
    return;
  }
  // Let AI chat panel handle its own context menu (suppress system menu but don't show terminal menu)
  if (target?.closest('.ai-chat-messages')) {
    event.preventDefault();
    return;
  }
  event.preventDefault();
  // Only show terminal context menu when right-clicking inside the terminal area
  // (.xterm or .terminal-container), not on AI bar, drawers, home, toolbars, etc.
  const inTerminal = target?.closest('.xterm') || target?.closest('.terminal-container');
  if (!inTerminal) {
    return;
  }
  // PuTTY-style right click: copy the selection if there is one, else paste.
  // Shift+right-click still opens the menu.
  if (settings?.terminalRightClick === 'paste' && !event.shiftKey && !target?.closest('.terminal-search-bar')) {
    document.getElementById('custom-context-menu')?.remove();
    const selection = getSelection();
    if (selection) {
      performCopy();
      TerminalRegistry.clearAllSelections();
    } else {
      performPaste();
    }
    return;
  }
  const existing = document.getElementById('custom-context-menu');
  if (existing) {
    existing.remove();
  }

  const menu = document.createElement('div');
  menu.id = 'custom-context-menu';
  menu.className = 'custom-context-menu';
  menu.style.left = `${event.clientX}px`;
  menu.style.top = `${event.clientY}px`;

  const { addItem, addDivider, open } = sessionMenu(menu);
  const hasSelection = !!getSelection();
  addItem(t('contextMenuCopy'), () => {
    performCopy();
  }, !hasSelection, 'copy');
  addItem(t('contextMenuPaste'), () => {
    performPaste();
  }, false, 'clipboardList');
  const focusedSession = TabManager.getActiveSessionId();
  addItem(t('contextMenuFind'), () => {
    if (focusedSession) openTerminalSearch(focusedSession);
  }, !focusedSession, 'search', 'find');
  addItem(t('contextMenuSnippets'), () => {
    openSnippetPalette();
  }, !focusedSession, 'terminal', 'snippets');

  addDivider();
  addItem(t('contextMenuNewTerminal'), () => { void createNewSession(); }, false, 'plus');
  if (focusedSession && sshConfigMap.has(focusedSession)) {
    addItem(t('tabMenuCloneTab'), () => { void duplicateSession(focusedSession); }, false, 'panelsTopLeft', 'duplicate');
  }
  addDivider();
  addItem(t('contextMenuHome'), () => { showHomeView(); renderTabs(); }, false, 'home');
  addItem(t('contextMenuSettings'), () => { openSettings(); }, false, 'settings');
  addDivider();
  const owner = TabManager.getActiveTab();
  const split = owner?.splitRoot.type === 'branch';
  const closeLabel = split ? (getLanguage() === 'zh' ? '关闭当前分屏' : 'Close current pane') : t('contextMenuCloseSession');
  addItem(closeLabel, () => {
    if (!owner || owner !== TabManager.getActiveTab() || focusedSession !== TabManager.getActiveSessionId()) return;
    const close = split ? TabManager.closePane(owner.id, owner.focusedPaneId) : TabManager.closeTab(owner.id);
    void close.then(() => {
      if (TabManager.activeTabId) void activateTab(TabManager.activeTabId);
      else showHomeView();
      renderTabs();
    });
  }, !owner, 'x', isMacPlatform ? 'close' : undefined);
  open();
}

// ── Utility windows: never the WebView's own menu ──

/**
 * Replace the WebView's built-in context menu in a utility window.
 *
 * The main window answers with the app's own menu (showCustomContextMenu); a
 * window that registers nothing — the connections window, for one — got
 * WKWebView's instead: "Reload" and "Inspect Element". That reads as a browser
 * page rather than an app, and "Reload" would discard the list the user is
 * working in.
 *
 * Text fields are routed to the app's editing menu rather than exempted: they
 * used to keep the native one, which is what still put a browser menu (Look Up /
 * Translate / Inspect Element) on the SSH dialog's server-address box.
 * A dropdown is the one exception that stays native — the app has nothing to add.
 */
export function suppressNativeContextMenu(): void {
  document.addEventListener('contextmenu', (event) => {
    const target = event.target as HTMLElement | null;
    const field = editableFieldAt(target);
    if (field) {
      showEditableContextMenu(event, field);
      return;
    }
    if (target instanceof HTMLSelectElement) {
      return;
    }
    event.preventDefault();
  });
}
