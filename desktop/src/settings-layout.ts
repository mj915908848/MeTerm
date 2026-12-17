/**
 * Building blocks for the settings window: a page per sidebar category, made
 * of titled groups whose rows sit in one card.
 */

export interface SettingsPage {
  key: string;
  label: string;
  icon: string;
  el: HTMLElement;
  /** Pages whose content is not made of card rows are left out of search. */
  searchable: boolean;
}

import { icon } from './icons';

export const SETTINGS_ICONS = {
  appearance: icon('appearance'),
  terminal: icon('terminal'),
  files: icon('folder'),
  window: icon('window'),
  connections: icon('server'),
  ai: icon('ai'),
  shortcuts: icon('shortcuts'),
  about: icon('about'),
};

/** A titled group of rows. Missing rows are skipped. */
export function createGroup(title: string | null, rows: Array<HTMLElement | null | undefined>): HTMLElement {
  const group = document.createElement('section');
  group.className = 'settings-group';
  if (title) {
    const h = document.createElement('h3');
    h.className = 'settings-group-title';
    h.textContent = title;
    group.appendChild(h);
  }
  const card = document.createElement('div');
  card.className = 'settings-card';
  for (const row of rows) if (row) card.appendChild(row);
  group.appendChild(card);
  return group;
}

export function createPage(title: string, groups: HTMLElement[]): HTMLElement {
  const page = document.createElement('div');
  page.className = 'settings-page';
  const h = document.createElement('h2');
  h.className = 'settings-page-title';
  h.textContent = title;
  page.appendChild(h);
  for (const g of groups) page.appendChild(g);
  return page;
}

/**
 * Turn a `<label><input type=checkbox> Text</label>` from an older checkbox
 * group into a card row with the text first and the switch at the end. The
 * input element itself is kept, so its handlers keep working.
 */
export function switchRow(input: HTMLInputElement | null): HTMLElement | null {
  const label = input?.closest('label');
  if (!input || !label) return null;
  const text = document.createElement('span');
  text.className = 'settings-switch-text';
  text.textContent = (label.textContent ?? '').trim();
  label.textContent = '';
  label.className = 'settings-switch-row';
  label.append(text, input);
  return label;
}
