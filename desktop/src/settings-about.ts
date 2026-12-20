import appIconUrl from '../src-tauri/icons/icon.svg';
import { t } from './i18n';
import { getVersion } from '@tauri-apps/api/app';
import { openUrl } from '@tauri-apps/plugin-opener';
import { checkUpdateNow } from './updater';
import { PROJECT_GITHUB_URL, PROJECT_REPOSITORY } from './project-links';

export function createAboutTab(): HTMLDivElement {
  const tab = document.createElement('div');
  tab.className = 'about-tab';

  // ── Hero section: logo + name + version ──
  const hero = document.createElement('div');
  hero.className = 'about-hero';

  const logoWrap = document.createElement('div');
  logoWrap.className = 'about-logo-wrap';
  logoWrap.innerHTML = `<img src="${appIconUrl}" width="68" height="68" alt="">`;
  hero.appendChild(logoWrap);

  const nameEl = document.createElement('div');
  nameEl.className = 'about-app-name';
  nameEl.textContent = 'MeTerm';
  hero.appendChild(nameEl);

  const versionEl = document.createElement('div');
  versionEl.className = 'about-app-version';
  versionEl.textContent = '...';
  hero.appendChild(versionEl);

  getVersion().then((v) => {
    versionEl.textContent = `v${v}`;
  }).catch(() => {});

  const descEl = document.createElement('div');
  descEl.className = 'about-app-desc';
  descEl.textContent = t('aboutDescription');
  hero.appendChild(descEl);

  tab.appendChild(hero);

  // ── Info list ──
  const infoList = document.createElement('div');
  infoList.className = 'about-info-list';

  const items: Array<{ label: string; value: string; action?: () => void }> = [
    {
      label: t('aboutGitHub'),
      value: PROJECT_REPOSITORY,
      action: () => void openUrl(PROJECT_GITHUB_URL),
    },
    { label: t('aboutLicense'), value: 'MIT' },
    { label: t('aboutCopyright'), value: `© ${new Date().getFullYear()} MeTerm` },
  ];

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'about-info-row';

    const label = document.createElement('span');
    label.className = 'about-info-label';
    label.textContent = item.label;

    const value = document.createElement('span');
    value.className = item.action ? 'about-info-value about-info-link' : 'about-info-value';
    value.textContent = item.value;
    if (item.action) {
      value.addEventListener('click', item.action);
    }

    row.appendChild(label);
    row.appendChild(value);
    infoList.appendChild(row);
  }

  tab.appendChild(infoList);

  // ── Check for updates button ──
  const updateBtn = document.createElement('button');
  updateBtn.className = 'about-update-btn';
  updateBtn.textContent = t('aboutCheckUpdate');
  updateBtn.addEventListener('click', () => {
    void checkUpdateNow();
  });
  tab.appendChild(updateBtn);

  // ── Open-source acknowledgments ──
  const ackSection = document.createElement('div');
  ackSection.className = 'about-acknowledgments';

  const ackTitle = document.createElement('div');
  ackTitle.className = 'about-ack-title';
  ackTitle.textContent = t('aboutOpenSource');
  ackSection.appendChild(ackTitle);

  const projects: Array<{ name: string; url: string; license: string; desc: string }> = [
    { name: 'xterm.js', url: 'https://github.com/xtermjs/xterm.js', license: 'MIT', desc: t('aboutAckXterm') },
    { name: 'Tauri', url: 'https://github.com/tauri-apps/tauri', license: 'MIT / Apache-2.0', desc: t('aboutAckTauri') },
    { name: 'Windows Terminal', url: 'https://github.com/microsoft/terminal', license: 'MIT', desc: t('aboutAckConpty') },
    { name: 'tldr-pages', url: 'https://github.com/tldr-pages/tldr', license: 'MIT / CC BY 4.0', desc: t('aboutAckTldr') },
    { name: 'SearXNG', url: 'https://github.com/searxng/searxng', license: 'AGPL-3.0', desc: t('aboutAckSearxng') },
    { name: 'CodeMirror', url: 'https://github.com/codemirror/dev', license: 'MIT', desc: t('aboutAckCodemirror') },
  ];

  for (const proj of projects) {
    const row = document.createElement('div');
    row.className = 'about-ack-row';

    const nameLink = document.createElement('a');
    nameLink.className = 'about-ack-name';
    nameLink.textContent = proj.name;
    nameLink.href = '#';
    nameLink.addEventListener('click', (e) => { e.preventDefault(); void openUrl(proj.url); });

    const licenseTag = document.createElement('span');
    licenseTag.className = 'about-ack-license';
    licenseTag.textContent = proj.license;

    const descEl = document.createElement('span');
    descEl.className = 'about-ack-desc';
    descEl.textContent = proj.desc;

    row.appendChild(nameLink);
    row.appendChild(licenseTag);
    row.appendChild(descEl);
    ackSection.appendChild(row);
  }

  tab.appendChild(ackSection);

  return tab;
}
