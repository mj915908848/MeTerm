import appIconUrl from '../src-tauri/icons/icon.svg';
/**
 * about-window.ts — Standalone About window renderer.
 * Loaded when URL contains ?window=about.
 */
import { openUrl } from '@tauri-apps/plugin-opener';
import { suppressNativeContextMenu } from './context-menu';
import { revealAfterPaint } from './window-utils';
import { getVersion } from '@tauri-apps/api/app';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { loadSettings } from './themes';
import { initLanguage, setLanguage, t } from './i18n';
import { applyVibrancy, applyWindowTheme } from './appearance';
import { PROJECT_GITHUB_URL, THIRD_PARTY_LICENSES_URL } from './project-links';

export function initAboutWindow(): void {
  // The About box is almost all inert text, so a right-click landed on the
  // WebView's own menu ("Reload" / "Inspect Element") — a browser's menu on a
  // page that only exists to show a version number. Nothing here needs the
  // platform menu; there are no form fields, so the suppressor simply drops it.
  suppressNativeContextMenu();
  initLanguage();
  const settings = loadSettings();
  setLanguage(settings.language);
  applyWindowTheme(settings);

  void applyVibrancy(settings.enableVibrancy);

  // Hide main app UI
  const app = document.getElementById('app');
  if (app) app.style.display = 'none';

  // Render immediately (version filled async)
  const container = document.createElement('div');
  container.className = 'about-container';
  container.setAttribute('data-tauri-drag-region', '');
  container.innerHTML = `
    <img src="${appIconUrl}" width="52" height="52" alt="" draggable="false">
    <div class="about-title">MeTerm</div>
    <div class="about-version"></div>
    <div class="about-body">${t('aboutDialogBody')}</div>
    <div class="about-links">
      <a class="about-link" href="#" data-url="${PROJECT_GITHUB_URL}">GitHub</a>
      <span class="about-link-sep">·</span>
      <a class="about-link" href="#" data-url="${THIRD_PARTY_LICENSES_URL}">${t('aboutLicenses')}</a>
    </div>
  `;
  document.body.appendChild(container);

  container.querySelectorAll('.about-link').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const url = (link as HTMLElement).dataset.url;
      if (url) void openUrl(url);
    });
  });

  getVersion().then((version) => {
    const versionEl = container.querySelector('.about-version');
    if (versionEl) versionEl.textContent = `v${version}`;
  }).catch(() => {});

  // Listen for theme changes from main window
  void listen('settings-changed', () => {
    const s = loadSettings();
    applyWindowTheme(s);
    void applyVibrancy(s.enableVibrancy);
  });

  void revealAfterPaint(getCurrentWindow().label);
}
