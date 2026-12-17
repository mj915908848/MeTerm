/** Home view with the connection manager, session actions, favorites and recent hosts. */
import { getVersion } from '@tauri-apps/api/app';
import { openUrl } from '@tauri-apps/plugin-opener';
import { t } from './i18n';
import { settings, supportsConnectionWorkflow } from './app-state';
import { icon } from './icons';
import { createOverlayScrollbar } from './overlay-scrollbar';
import { createOverview } from './home-overview';
import { createConnectionManager, refreshConnectionManager } from './home-connection-manager';
import { renderSearchOverlay, hideSearchOverlay } from './home-dashboard-right';
import { createUnifiedSearch } from './home-dashboard-search';
import { NEW_ACTIONS, runNewConnectionAction } from './connection-sidebar';

// Re-export names kept for ssh.ts / view-manager backwards compat.
export { createDashboardHomeView as createSSHHomeView, updateDashboardHomeView as updateSSHHomeView };

const GITHUB_URL = 'https://github.com/paidaxingyo666/MeTerm';
const GITEE_URL = 'https://gitee.com/paidaxingy666/me-term';

/** Short labels for the pills beside the search box; the tooltip has the full one. */
const QUICK_LABELS: Record<'local' | 'ssh', () => string> = {
  local: () => (settings?.language === 'zh' ? '本地终端' : 'Local'),
  ssh: () => settings.language === 'zh' ? '新建连接' : 'New connection',
};

const escapeLabel = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const SEARCH_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>';

function createFooterLink(label: string, url: string): HTMLAnchorElement {
  const link = document.createElement('a');
  link.className = 'home-dash-footer-link';
  link.href = '#';
  link.textContent = label;
  link.onclick = (event) => {
    event.preventDefault();
    void openUrl(url);
  };
  return link;
}

export function createDashboardHomeView(): HTMLDivElement {
  const container = document.createElement('div');
  container.className = 'home-view home-dashboard';
  container.id = 'home-view';

  const scroll = document.createElement('div');
  scroll.className = 'home-dash-scroll';
  createOverlayScrollbar({ viewport: scroll, container: scroll });

  const searchRow = document.createElement('div');
  searchRow.className = 'home-dash-search-row';
  const searchInput = document.createElement('input');
  if (!supportsConnectionWorkflow) {
    const searchWrap = document.createElement('div');
    searchWrap.className = 'home-dash-search-wrap';

    const searchIcon = document.createElement('span');
    searchIcon.className = 'home-dash-search-icon';
    searchIcon.innerHTML = SEARCH_ICON;

    searchInput.className = 'home-dash-search-input';
    searchInput.type = 'text';
    searchInput.placeholder = t('homeSearchPlaceholder');
    searchInput.id = 'home-search-input';

    const kbd = document.createElement('span');
    kbd.className = 'home-dash-search-kbd';
    kbd.textContent = '⌘K';

    searchWrap.appendChild(searchIcon);
    searchWrap.appendChild(searchInput);
    searchWrap.appendChild(kbd);
    searchRow.appendChild(searchWrap);
  }

  if (supportsConnectionWorkflow) {
    const title = document.createElement('h1');
    title.textContent = t('connectionLibrary');
    searchRow.append(title);
  }
  for (const action of NEW_ACTIONS) {
    const btn = document.createElement('button');
    btn.className = `home-dash-quick-btn home-dash-quick-${action.cls}`;
    btn.type = 'button';
    btn.dataset.kind = action.kind;
    btn.title = t(action.labelKey);
    btn.innerHTML = `<span class="home-dash-quick-icon">${icon(action.kind === 'ssh' ? 'plus' : action.iconName)}</span>`
      + `<span class="home-dash-quick-label">${escapeLabel(QUICK_LABELS[action.kind]())}</span>`;
    btn.onclick = () => runNewConnectionAction(action.kind);
    if (action.ctxMenu) {
      btn.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        document.dispatchEvent(new CustomEvent('new-local-session-menu', {
          detail: { mouseEvent: event, anchor: btn },
        }));
      });
    }
    searchRow.appendChild(btn);
  }

  const overlay = document.createElement('div');
  overlay.className = 'home-search-overlay';
  overlay.id = 'home-search-overlay';
  overlay.style.display = 'none';
  if (!supportsConnectionWorkflow) searchRow.appendChild(overlay);
  scroll.appendChild(searchRow);

  if (supportsConnectionWorkflow) {
    const refreshOverview = createOverview(scroll);
    container.appendChild(createConnectionManager(scroll, refreshOverview));
  } else {
    for (const id of ['home-favorites', 'home-recent-activity']) {
      const section = document.createElement('div');
      section.id = id;
      scroll.appendChild(section);
    }
    container.appendChild(createConnectionManager(scroll));
  }

  // ── Footer (outside the scroll, pinned to the bottom) ──
  const footer = document.createElement('div');
  footer.className = 'home-dash-footer';

  const versionLabel = document.createElement('span');
  versionLabel.className = 'home-dash-footer-version';
  versionLabel.textContent = 'MeTerm';
  footer.appendChild(versionLabel);

  const footerLinks: ReadonlyArray<readonly [string, string]> = [
    ['GitHub', GITHUB_URL],
    ['Gitee', GITEE_URL],
    [t('aboutLicenses'), `${GITHUB_URL}/blob/main/THIRD_PARTY_LICENSES.md`],
  ];
  for (const [label, url] of footerLinks) {
    const sep = document.createElement('span');
    sep.className = 'home-dash-footer-sep';
    sep.textContent = '·';
    footer.appendChild(sep);
    footer.appendChild(createFooterLink(label, url));
  }
  const stats = scroll.querySelector('.home-stats');
  if (stats) footer.prepend(stats);
  container.appendChild(footer);

  // The bundled version is read asynchronously; until it lands the footer shows
  // the bare product name rather than a wrong number.
  void getVersion()
    .then((version) => {
      versionLabel.textContent = t('homeFooterVersion').replace('{version}', version);
    })
    .catch(() => {});

  if (supportsConnectionWorkflow) return container;
  // Legacy home search.
  const search = createUnifiedSearch({
    onLeftUpdate: () => {
      // Results live in the overlay only — the page behind it never filters.
    },
    onRightUpdate: (query: string) => renderSearchOverlay(overlay, query),
  });

  searchInput.addEventListener('input', () => {
    // Drop the old web tab immediately, including during debounce.
    hideSearchOverlay(overlay);
    search.search(searchInput.value.trim());
  });

  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      searchInput.value = '';
      search.search('');
      searchInput.blur();
    }
  });

  const onDocumentMouseDown = (event: MouseEvent) => {
    if (overlay.style.display !== 'none' && !searchRow.contains(event.target as Node)) {
      hideSearchOverlay(overlay);
    }
  };
  document.addEventListener('mousedown', onDocumentMouseDown);

  // ⌘K / Ctrl+K focuses the search box — but only while the page is on screen
  // (offsetParent is null once the view is detached).
  const onKeydown = (event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
      const input = document.getElementById('home-search-input') as HTMLInputElement | null;
      if (input && input.offsetParent !== null) {
        event.preventDefault();
        input.focus();
        input.select();
      }
    }
  };
  document.addEventListener('keydown', onKeydown);

  // The view is created and destroyed on every home/terminal switch, so the
  // document-level listeners must go with it.
  const observer = new MutationObserver(() => {
    if (!document.getElementById('home-view')) {
      document.removeEventListener('mousedown', onDocumentMouseDown);
      document.removeEventListener('keydown', onKeydown);
      observer.disconnect();
      search.destroy();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  return container;
}

export function updateDashboardHomeView(): void {
  refreshConnectionManager();
}
