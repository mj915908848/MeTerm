import { actionButton as button } from './ui-controls';
import { t, tf, translatedLabels } from './i18n';
import { defaultPreference, type AppSettings } from './themes';
import { matchesSetting, preferenceFor, searchTerms, type Preference } from './settings-catalog';
import type { SettingsSelect } from './custom-select';
import type { SettingsPage } from './settings-layout';

function format(key: Preference, value: string | number | boolean, select?: SettingsSelect): string {
  if (select) {
    const options = select.el.querySelectorAll<HTMLElement>('option, .custom-select-option');
    const choice = Array.from(options).find(el => (el.dataset.value ?? (el as HTMLOptionElement).value) === String(value));
    if (choice?.textContent) return choice.textContent;
  }
  if (typeof value === 'boolean') return (key === 'fileLinkSkipConfirm' ? !value : value) ? t('settingsOn') : t('settingsOff');
  if (key === 'aiHistoryBudgetTokens') return Number(value) / 1024 + 'K';
  if (key === 'aiAgentMaxIterations' && !value) return '∞';
  return value === '' ? t('systemDefault') : String(value);
}

const extraTerms: Record<string, string> = {
  'ai-provider-list': 'api key token endpoint base url 模型 服务商 密钥 OpenAI Gemini Anthropic',
  'ai-permission-rules': 'permissions rules 授权 权限 规则 批准',
  'ai-host-notes': 'memory host notes 主机记忆 备忘',
  'ai-personal': 'memory preferences 偏好 记忆',
  'snippet-settings': 'snippet shortcut command template 命令片段 快捷命令 模板 快捷键',
  'settings-advanced-row': 'advanced 高级',
};

export function setupSettingsDiscovery(
  panel: HTMLElement, pages: SettingsPage[], read: () => AppSettings, activate: (key: string) => void,
) {
  const sidebar = panel.querySelector<HTMLElement>('.settings-sidebar')!;
  const content = panel.querySelector<HTMLElement>('.settings-content')!;
  const search = sidebar.querySelector<HTMLInputElement>('.settings-search')!;
  const empty = content.querySelector<HTMLElement>('.settings-search-empty')!;
  const labels = translatedLabels();
  search.setAttribute('aria-label', t('settingsSearchPlaceholder'));
  sidebar.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const buttons = Array.from(sidebar.querySelectorAll<HTMLButtonElement>('.settings-nav-item:not(:disabled)'));
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    if (index < 0 || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
    buttons[next].focus();
  });
  search.title = t('settingsSearchPlaceholder') + (document.documentElement.classList.contains('platform-macos') ? ' (⌘F)' : ' (Ctrl+F)');
  panel.classList.add('settings-discovery');
  const both = (s: string) => labels.get(s) ?? s;
  const index = pages.map(page => {
    const pageTerms = both(page.label);
    const groups = Array.from(page.el.querySelectorAll<HTMLElement>('.settings-group'), group => {
      const title = group.querySelector('.settings-group-title')?.textContent ?? '';
      const rows = Array.from(group.querySelectorAll<HTMLElement>('.settings-card > *'), row => {
        const pref = preferenceFor(row);
        // Only index static labels and hints, never editor contents, notes or connection data.
        const label = row.querySelector(':scope > label:first-child, :scope > .settings-switch-text');
        const name = label?.firstChild?.textContent?.trim().replace(/[:：]$/, '').trim() || title;
        const hint = label?.querySelector('.settings-row-hint')?.textContent ?? '';
        const extra = Array.from(row.classList, cls => extraTerms[cls]).filter(Boolean);
        if (group.id === 'settings-files' || title === t('settingsGroupFmOpen')) extra.push('SFTP File Manager 文件管理器');
        if (title === 'Agent Skills') extra.push('技能 模板');
        if (name === '运行统计' || name === 'Run statistics') extra.push('运行统计 用量 usage statistics');
        if (title === t('aiGroupWebSearch')) extra.push('searxng');
        if (pref?.common) extra.push('常用 common');
        const terms = searchTerms([pageTerms, both(title), both(name), both(hint), ...extra,
          pref?.key, pref?.keywords, row.querySelector('input[id]')?.id].join(' '));
        return { row, name, terms, pref };
      });
      return { group, title, rows };
    });
    return { page, pageTerms: searchTerms(pageTerms), groups };
  });

  // Link to long sections without duplicating their live controls.
  for (const { page, groups } of index) {
    if (groups.length < 4) continue;
    const jump = document.createElement('div');
    jump.className = 'settings-jump';
    for (const { group, title } of groups) {
      if (title) jump.append(button(title, () => {
        group.tabIndex = -1;
        group.focus({ preventScroll: true });
        group.scrollIntoView({ block: 'start' });
      }));
    }
    page.el.querySelector('.settings-page-title')?.after(jump);
  }

  const common = button(t('settingsCommon'), () => activate('common'));
  const changed = button(t('settingsModified'), () => activate('modified'));
  const badge = document.createElement('span');
  changed.append(badge);
  const shortcuts = document.createElement('div');
  shortcuts.className = 'settings-shortcuts';
  for (const [btn, key] of [[common, 'common'], [changed, 'modified']] as const) {
    btn.className = 'settings-nav-item';
    btn.dataset.tab = key;
    shortcuts.append(btn);
  }
  search.after(shortcuts);
  const summary = document.createElement('div');
  summary.className = 'settings-summary';
  summary.setAttribute('role', 'status');
  const changes = document.createElement('div');
  changes.className = 'settings-changes';
  content.prepend(summary, changes);

  const sections = index.flatMap(({ page, groups }) => groups.map(({ group, title, rows }) => ({
    title: title ? page.label + ' · ' + title : page.label,
    group,
    entries: rows.flatMap(({ row, name, pref }) => pref ? [{ page, group, row, name, pref,
      initial: defaultPreference(pref.key) ?? pref.fallback!,
    }] : []),
  })));
  const entries = sections.flatMap(section => section.entries);

  function refreshChanges() {
    const settings = read();
    const modified = entries.filter(({ pref, initial, row }) => {
      const different = (settings[pref.key] ?? initial) !== initial;
      row.classList.toggle('settings-modified', different);
      return different;
    });
    badge.textContent = String(modified.length);
    if (panel.dataset.tab !== 'modified' || search.value.trim()) return;

    changes.replaceChildren();
    const hint = document.createElement('p');
    hint.textContent = modified.length
      ? t('settingsChangedHint')
      : t('settingsUnchanged');
    changes.append(hint);
    // Reset one visible section at a time, even when several share a page.
    for (const { group, title } of sections) {
      const items = modified.filter(item => item.group === group);
      if (!items.length) continue;
      const heading = document.createElement('h3');
      heading.className = 'settings-group-title';
      heading.textContent = title;
      if (items.length > 1) {
        const reset = button(t('settingsResetCategory'), async () => {
          const { confirm } = await import('@tauri-apps/plugin-dialog');
          const msg = t('settingsConfirmReset');
          if (!await confirm([msg, ...items.map(i => i.name)].join('\n'), { title, kind: 'warning' })) return;
          if (!reset.isConnected) return;
          for (const item of items) item.pref.restore(item.initial);
        });
        heading.append(reset);
      }
      const card = document.createElement('div');
      card.className = 'settings-card';
      for (const { page, row, name, pref, initial } of items) {
        const line = document.createElement('div');
        const target = button(name, () => {
          activate(page.key);
          if (row.classList.contains('settings-advanced-row')) {
            group.querySelector<HTMLButtonElement>('.settings-advanced-toggle[aria-expanded=false]')?.click();
          }
          const dest = row.style.display === 'none' ? group : row;
          dest.tabIndex = -1;
          dest.focus({ preventScroll: true });
          dest.scrollIntoView({ block: 'center' });
        });
        const values = document.createElement('small');
        values.textContent = format(pref.key, settings[pref.key]!, pref.select)
          + ' → ' + tf('settingsDefaultValue', { value: format(pref.key, initial, pref.select) });
        target.append(values);
        const reset = button(t('settingsReset'), () => pref.restore(initial));
        reset.setAttribute('aria-label', reset.textContent + ' · ' + name);
        line.append(target, reset);
        card.append(line);
      }
      changes.append(heading, card);
    }
  }

  function filter() {
    const q = search.value.trim();
    const mode = q ? 'search' : panel.dataset.tab;
    const filtering = mode === 'search' || mode === 'common';
    const modified = mode === 'modified';
    panel.classList.toggle('settings-searching', filtering);
    changes.hidden = !modified;
    let count = 0;
    for (const { page, pageTerms, groups } of index) {
      let hits = 0;
      if (filtering) {
        for (const { group, title, rows } of groups) {
          let visible = false;
          for (const { row, pref, terms } of rows) {
            const hit = !row.classList.contains('settings-advanced-toggle') && (mode === 'common'
              ? pref?.common || row.classList.contains('ai-provider-list') || title === t('settingsGroupGeneral')
              : matchesSetting(row.dataset.binding ? terms + ' ' + searchTerms(row.dataset.binding) : terms, q));
            row.classList.toggle('settings-search-miss', !hit);
            if (hit && row.style.display !== 'none' && !row.hidden) { visible = true; hits++; }
          }
          group.classList.toggle('settings-search-miss', !visible);
        }
        if (!page.searchable && q && matchesSetting(pageTerms, q)) hits++;
      }
      count += hits;
      page.el.classList.toggle('settings-search-hit', hits > 0);
    }
    for (const btn of sidebar.querySelectorAll<HTMLElement>('.settings-nav-item')) {
      const active = btn.dataset.tab === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-current', active ? 'page' : 'false');
    }
    empty.hidden = !filtering || count > 0;
    summary.hidden = !filtering && !modified;
    summary.textContent = modified ? t('settingsModified') : mode === 'common' ? t('settingsCommon')
      : tf('settingsResultCount', { count });
    refreshChanges();
  }
  search.addEventListener('input', () => { filter(); content.scrollTop = 0; });
  search.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (search.value.trim() && (event.key === 'Enter' || event.key === 'ArrowDown')) {
      const first = Array.from(content.querySelectorAll<HTMLElement>(
        '.settings-search-hit :is(input,button,select,textarea,[tabindex="0"]):not(:disabled)'
      )).find(el => el.getClientRects().length && el.tabIndex >= 0);
      if (first) {
        event.preventDefault();
        first.focus();
        first.scrollIntoView({ block: 'nearest' });
      }
    }
    if (event.key === 'Escape' && search.value) {
      event.preventDefault();
      event.stopPropagation();
      search.value = '';
      filter();
      content.scrollTop = 0;
    }
  }, true);
  // A category reset may trigger several linked controls in the same turn.
  let scheduled = false;
  function scheduleRefresh() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (search.value.trim() || panel.dataset.tab === 'common') filter();
      else refreshChanges();
    });
  }
  return { filter, scheduleRefresh };
}
