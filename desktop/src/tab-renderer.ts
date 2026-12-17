import { resolveSshTabTitle } from './ssh-tab-title';
import { loadSettings } from './themes';
/**
 * tab-renderer.ts — Tab bar rendering and progress indicators
 *
 * Extracted from main.ts. Contains:
 * - renderTabs()
 * - syncTabMarqueeState()
 * - ensureScrollButtons() / removeScrollButtons()
 * - scrollActiveTabIntoView()
 * - applyProgressLayer()
 * - syncTabProgressLayers()
 * - syncGalleryProgressBars()
 */

import { TabManager } from './tabs';
import { TerminalRegistry } from './terminal';
import { planTabWidths } from './tab-layout';
import { syncTabMarqueeFor } from './tab-marquee';
import { getAllLeaves } from './split-pane';
import { StatusBar, escapeHtml } from './status-bar';
import { icon } from './icons';
import { t } from './i18n';
import { pendingMasterRequests } from './overlays';
import { initTabDrag } from './tab-drag';
import { invoke } from '@tauri-apps/api/core';
import { activateTab, showHomeView, statusLabel, connectionLabelFor } from './view-manager';
import {
  isHomeView, isGalleryView,
  sshConfigMap, sessionProgressMap,
} from './app-state';

// ── DOM elements (lazily cached) ──

let _tabBarEl: HTMLDivElement | null = null;
let _toolbarTabsEl: HTMLDivElement | null = null;

function getTabBarEl(): HTMLDivElement {
  if (!_tabBarEl) _tabBarEl = document.getElementById('tab-bar') as HTMLDivElement;
  return _tabBarEl;
}

function getToolbarTabsEl(): HTMLDivElement {
  if (!_toolbarTabsEl) _toolbarTabsEl = document.getElementById('window-toolbar-tabs') as HTMLDivElement;
  return _toolbarTabsEl;
}

// ── Late-bound callbacks ──

let _showTabContextMenu: (e: MouseEvent, tab: any, index: number) => void = () => {};

export function setTabRendererCallbacks(cbs: {
  showTabContextMenu: (e: MouseEvent, tab: any, index: number) => void;
}): void {
  _showTabContextMenu = cbs.showTabContextMenu;
}

// ── Progress layer ──

export function applyProgressLayer(el: HTMLElement, progress: { state: number; percent: number } | null): void {
  let layer = el.querySelector('.osc-progress-layer') as HTMLDivElement | null;
  if (!progress || progress.state === 0) {
    if (layer) layer.remove();
    return;
  }
  let fill: HTMLDivElement;
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'osc-progress-layer';
    fill = document.createElement('div');
    fill.className = 'osc-progress-fill';
    layer.appendChild(fill);
    el.insertBefore(layer, el.firstChild);
  } else {
    fill = layer.querySelector('.osc-progress-fill') as HTMLDivElement;
  }
  fill.classList.remove('normal', 'error', 'indeterminate');
  if (progress.state === 1) {
    fill.classList.add('normal');
    fill.style.width = `${progress.percent}%`;
  } else if (progress.state === 2) {
    fill.classList.add('error');
    fill.style.width = `${progress.percent}%`;
  } else if (progress.state === 3) {
    fill.classList.add('indeterminate');
    fill.style.width = '100%';
  }
}

export function syncTabProgressLayers(): void {
  const toolbarTabsEl = getToolbarTabsEl();
  const scrollContainer = toolbarTabsEl.querySelector('.tab-scroll-container');
  if (!scrollContainer) return;
  const tabNodes = Array.from(scrollContainer.querySelectorAll('.title-tab')) as HTMLButtonElement[];
  TabManager.tabs.forEach((tab, i) => {
    const node = tabNodes[i];
    if (!node) return;
    const leaves = getAllLeaves(tab.splitRoot);
    // Use the first leaf's progress for the tab indicator
    let tabProgress: { state: number; percent: number } | null = null;
    for (const leaf of leaves) {
      const p = sessionProgressMap.get(leaf.sessionId);
      if (p && p.state !== 0) { tabProgress = p; break; }
    }
    applyProgressLayer(node, tabProgress);
  });
}

export function syncGalleryProgressBars(): void {
  const cards = document.querySelectorAll('.session-card[data-session-id]') as NodeListOf<HTMLDivElement>;
  cards.forEach((card) => {
    const sessionId = card.dataset.sessionId;
    if (!sessionId) return;
    const fill = card.querySelector('.gallery-progress-fill') as HTMLDivElement | null;
    if (!fill) return;
    const progress = sessionProgressMap.get(sessionId);
    fill.classList.remove('normal', 'error', 'indeterminate');
    if (!progress || progress.state === 0) {
      fill.style.width = '0%';
      return;
    }
    if (progress.state === 1) {
      fill.classList.add('normal');
      fill.style.width = `${progress.percent}%`;
    } else if (progress.state === 2) {
      fill.classList.add('error');
      fill.style.width = `${progress.percent}%`;
    } else if (progress.state === 3) {
      fill.classList.add('indeterminate');
      fill.style.width = '100%';
    }
  });
}

// ── Main tab rendering ──

export function renderTabs(): void {
  const tabBarEl = getTabBarEl();
  const toolbarTabsEl = getToolbarTabsEl();

  tabBarEl.innerHTML = '';
  tabBarEl.style.display = 'none';
  toolbarTabsEl.innerHTML = '';
  if (TabManager.tabs.length === 0) {
    void invoke('set_has_open_tabs', { hasOpenTabs: false });
    return;
  }

  // Create scroll container for tabs
  const scrollContainer = document.createElement('div');
  scrollContainer.className = 'tab-scroll-container';

  const sshTabTitleMode = loadSettings().sshTabTitleMode;
  TabManager.tabs.forEach((tab) => {
    const node = document.createElement('button');
    const tabLeaves = getAllLeaves(tab.splitRoot);
    const hasPendingRequest = tabLeaves.some((l) => pendingMasterRequests.has(l.sessionId));
    const isActive = tab.id === TabManager.activeTabId && !isHomeView && !isGalleryView;
    node.className = `title-tab${isActive ? ' active' : ''}${hasPendingRequest && !isActive ? ' tab-breathing' : ''}`;
    node.type = 'button';
    const focusedSessionId = (tabLeaves.find(leaf => leaf.id === tab.focusedPaneId) ?? tabLeaves[0])?.sessionId;
    const focusedConfig = focusedSessionId ? sshConfigMap.get(focusedSessionId) : undefined;
    const displayTitle = resolveSshTabTitle(tab.title, focusedConfig, sshTabTitleMode);
    const isSSH = tabLeaves.some((l) => sshConfigMap.has(l.sessionId));
    const symbol = tab.status === 'disconnected' ? 'circleAlert'
      : tab.status === 'connecting' ? 'loaderCircle'
      : tab.splitRoot.type === 'branch' ? (tab.splitRoot.direction === 'horizontal' ? 'columns' : 'rows')
      : isSSH ? 'ssh' : 'terminal';
    const sessionIcon = icon(symbol, 14, 'tab-session-icon');
    node.dataset.status = tab.status;
    node.setAttribute('aria-pressed', String(isActive));
    node.setAttribute('aria-haspopup', 'menu');
    const iconArea = `<span class="tab-icon-area">${sessionIcon}</span>`;
    node.innerHTML = `${iconArea}<span class="title-tab-track"><span class="title-tab-track-inner"><span class="title-tab-text primary">${escapeHtml(displayTitle)}</span><span class="title-tab-text duplicate" aria-hidden="true">${escapeHtml(displayTitle)}</span></span></span>`;
    node.title = `${displayTitle} · ${statusLabel(tab.status)}`;
    node.setAttribute('aria-label', node.title);
    node.onkeydown = e => {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        const rect = node.getBoundingClientRect();
        _showTabContextMenu(new MouseEvent('contextmenu', { clientX: rect.left, clientY: rect.bottom }),
          tab, TabManager.tabs.indexOf(tab));
      } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && !e.altKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        const index = TabManager.tabs.indexOf(tab);
        const last = TabManager.tabs.length - 1;
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? last
          : Math.max(0, Math.min(last, index + (e.key === 'ArrowLeft' ? -1 : 1)));
        if (e.shiftKey) TabManager.reorderTab(index, next);
        toolbarTabsEl.querySelectorAll<HTMLButtonElement>('.title-tab')[next]?.focus();
      }
    };
    node.onclick = async () => {
      TabManager.activate(tab.id);
      await activateTab(tab.id);
      const activeSessionId = TabManager.getActiveSessionId();
      StatusBar.setConnection(tab.status, connectionLabelFor(activeSessionId));
      renderTabs();
    };

    const close = document.createElement('span');
    close.className = 'tab-close';
    close.title = t('tabMenuCloseTab');
    close.innerHTML = icon('x', 13);
    close.onclick = async (e) => {
      e.stopPropagation();
      await TabManager.closeTab(tab.id);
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
    };

    node.addEventListener('contextmenu', (e) => {
      _showTabContextMenu(e, tab, TabManager.tabs.indexOf(tab));
    });

    node.appendChild(close);

    // OSC 9;4 progress layer for this tab
    const tabLeavesList = getAllLeaves(tab.splitRoot);
    let tabProgress: { state: number; percent: number } | null = null;
    for (const leaf of tabLeavesList) {
      const p = sessionProgressMap.get(leaf.sessionId);
      if (p && p.state !== 0) { tabProgress = p; break; }
    }
    applyProgressLayer(node, tabProgress);

    scrollContainer.appendChild(node);
    initTabDrag(node, tab.id);
  });

  toolbarTabsEl.appendChild(scrollContainer);

  requestAnimationFrame(() => {
    syncTabMarqueeState();
    scrollActiveTabIntoView();
  });

  void invoke('set_has_open_tabs', { hasOpenTabs: TabManager.tabs.length > 0 });
}

// ── Tab marquee / overflow ──

export function syncTabMarqueeState(): void {
  const toolbarTabsEl = getToolbarTabsEl();
  const scrollContainer = toolbarTabsEl.querySelector('.tab-scroll-container') as HTMLDivElement | null;
  if (!scrollContainer) return;

  const allNodes = Array.from(scrollContainer.querySelectorAll('.title-tab')) as HTMLButtonElement[];
  if (allNodes.length === 0) {
    toolbarTabsEl.classList.remove('overflow-mode');
    return;
  }

  const tabsGap = 6;

  // Floor a tab may shrink to before the row switches to horizontal scrolling:
  //   border(2) + padding(12) + gap-to-close(6) + close-margin(4) + close(16) = 40px chrome
  //   + text area: 44px (3 CJK chars or 6 Latin chars at 12px monospace ≈ 6 × 7.2px)
  //   + icon area ~24px extra for tabs with icons
  const MIN_TEXT_WIDTH = 44;
  const TAB_CHROME = 40; // border(2) + padding(12) + gap(6) + close-margin(4) + close(16)
  const ICON_EXTRA = 24; // icon-area width
  const TEXT_TAIL_SLACK = 6; // keeps the last glyph clear of the close button
  const minWidths = allNodes.map((node) => {
    const hasIcons = node.querySelector('.tab-icon-area') !== null;
    return TAB_CHROME + MIN_TEXT_WIDTH + (hasIcons ? ICON_EXTRA : 0);
  });

  // Width each tab needs to show its own title in full: everything before the
  // text (padding + icon + gap), the title itself, and the absolutely
  // positioned close button the text must not slide under. Capped by the tab's
  // own CSS max-width so a single very long name cannot claim the whole row.
  const fullWidths = allNodes.map((node, index) => {
    const primaryEl = node.querySelector('.title-tab-text.primary') as HTMLSpanElement | null;
    if (!primaryEl) return minWidths[index];

    const style = getComputedStyle(node);
    const paddingX = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
    const borderX = (Number.parseFloat(style.borderLeftWidth) || 0) + (Number.parseFloat(style.borderRightWidth) || 0);
    const innerGap = Number.parseFloat(style.columnGap || style.gap || '6') || tabsGap;
    const iconEl = node.querySelector('.tab-icon-area') as HTMLElement | null;
    const iconWidth = iconEl ? iconEl.offsetWidth : 0;
    const closeEl = node.querySelector('.tab-close') as HTMLSpanElement | null;
    const closeWidth = closeEl ? closeEl.offsetWidth : 0;

    const chrome = paddingX + borderX + (iconWidth > 0 ? iconWidth + innerGap : 0) + closeWidth;
    const needed = Math.ceil(primaryEl.scrollWidth + chrome + (closeWidth > 0 ? TEXT_TAIL_SLACK : 0));
    const cap = Number.parseFloat(style.maxWidth);

    return Math.max(minWidths[index], Number.isFinite(cap) ? Math.min(needed, cap) : needed);
  });

  // `#window-toolbar-tabs` pads itself; only the content box holds the tabs.
  const tabsStyle = getComputedStyle(toolbarTabsEl);
  const available = Math.max(
    0,
    toolbarTabsEl.clientWidth
      - (Number.parseFloat(tabsStyle.paddingLeft) || 0)
      - (Number.parseFloat(tabsStyle.paddingRight) || 0),
  );

  const plan = planTabWidths({ fullWidths, minWidths, available, gap: tabsGap });

  allNodes.forEach((node, index) => {
    node.style.width = `${plan.widths[index]}px`;
  });

  if (plan.overflow) {
    // Even the floors do not fit: keep the tabs readable and scroll the row.
    toolbarTabsEl.classList.add('overflow-mode');
    ensureScrollButtons(scrollContainer);
  } else {
    toolbarTabsEl.classList.remove('overflow-mode');
    removeScrollButtons();
  }

  // Marquee animation for individual tabs. The editor strip deliberately does
  // not use this — it plans widths so a full host:/path shows whenever it fits.
  allNodes.forEach((node) => syncTabMarqueeFor(node));
}

function ensureScrollButtons(scrollContainer: HTMLDivElement): void {
  const toolbarTabsEl = getToolbarTabsEl();
  // Check if scroll buttons already exist
  if (toolbarTabsEl.querySelector('.tab-scroll-btn')) return;

  const leftBtn = document.createElement('button');
  leftBtn.className = 'tab-scroll-btn tab-scroll-left';
  leftBtn.type = 'button';
  leftBtn.innerHTML = `<span class="tab-icon">${icon('chevronLeft')}</span>`;

  const rightBtn = document.createElement('button');
  rightBtn.className = 'tab-scroll-btn tab-scroll-right';
  rightBtn.type = 'button';
  rightBtn.innerHTML = `<span class="tab-icon">${icon('chevronRight')}</span>`;

  // Insert: [leftBtn] [scrollContainer] [rightBtn]
  toolbarTabsEl.insertBefore(leftBtn, scrollContainer);
  toolbarTabsEl.appendChild(rightBtn);

  // Update arrow visibility based on scroll position
  const updateArrows = () => {
    const sl = scrollContainer.scrollLeft;
    const maxScroll = scrollContainer.scrollWidth - scrollContainer.clientWidth;
    leftBtn.classList.toggle('hidden', sl <= 0);
    rightBtn.classList.toggle('hidden', sl >= maxScroll - 1);
  };

  // Click: scroll one tab width
  leftBtn.addEventListener('click', () => {
    const tabWidth = scrollContainer.querySelector('.title-tab')?.getBoundingClientRect().width || 80;
    scrollContainer.scrollBy({ left: -tabWidth, behavior: 'smooth' });
  });
  rightBtn.addEventListener('click', () => {
    const tabWidth = scrollContainer.querySelector('.title-tab')?.getBoundingClientRect().width || 80;
    scrollContainer.scrollBy({ left: tabWidth, behavior: 'smooth' });
  });

  // Hold: continuous scroll after 300ms delay
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let holdInterval: ReturnType<typeof setInterval> | null = null;

  const startHold = (direction: number) => {
    holdTimer = setTimeout(() => {
      holdInterval = setInterval(() => {
        scrollContainer.scrollBy({ left: direction * 8 });
        updateArrows();
      }, 50);
    }, 300);
  };

  const stopHold = () => {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (holdInterval) { clearInterval(holdInterval); holdInterval = null; }
  };

  leftBtn.addEventListener('pointerdown', () => startHold(-1));
  rightBtn.addEventListener('pointerdown', () => startHold(1));
  leftBtn.addEventListener('pointerup', stopHold);
  rightBtn.addEventListener('pointerup', stopHold);
  leftBtn.addEventListener('pointerleave', stopHold);
  rightBtn.addEventListener('pointerleave', stopHold);

  // Right-click: jump to start/end
  leftBtn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    scrollContainer.scrollTo({ left: 0, behavior: 'smooth' });
  });
  rightBtn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    scrollContainer.scrollTo({ left: scrollContainer.scrollWidth, behavior: 'smooth' });
  });

  // Listen for scroll events to update arrow visibility
  scrollContainer.addEventListener('scroll', updateArrows);

  // Initial update
  requestAnimationFrame(updateArrows);
}

function removeScrollButtons(): void {
  const toolbarTabsEl = getToolbarTabsEl();
  const buttons = toolbarTabsEl.querySelectorAll('.tab-scroll-btn');
  buttons.forEach((btn) => btn.remove());
}

function scrollActiveTabIntoView(): void {
  const toolbarTabsEl = getToolbarTabsEl();
  const scrollContainer = toolbarTabsEl.querySelector('.tab-scroll-container') as HTMLDivElement | null;
  if (!scrollContainer) return;
  const activeTab = scrollContainer.querySelector('.title-tab.active') as HTMLElement | null;
  if (!activeTab) return;
  // Only scroll if in overflow mode
  if (scrollContainer.scrollWidth <= scrollContainer.clientWidth) return;

  const containerRect = scrollContainer.getBoundingClientRect();
  const tabRect = activeTab.getBoundingClientRect();

  if (tabRect.left < containerRect.left) {
    scrollContainer.scrollBy({ left: tabRect.left - containerRect.left - 4, behavior: 'smooth' });
  } else if (tabRect.right > containerRect.right) {
    scrollContainer.scrollBy({ left: tabRect.right - containerRect.right + 4, behavior: 'smooth' });
  }
}
