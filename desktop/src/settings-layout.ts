import { uiButton, uiInput } from './ui-controls';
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
  window: icon('window'),
  connections: icon('server'),
  ai: icon('ai'),
  shortcuts: icon('shortcuts'),
  about: icon('about'),
};

/** A titled group of rows. Missing rows are skipped. */
export function createGroup(title: string | null, rows: Array<HTMLElement | null | undefined>, id?: string): HTMLElement {
  const group = document.createElement('section');
  group.className = 'settings-group';
  if (id) group.id = id;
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

export function settingLabel(text: string, hint?: string): HTMLLabelElement {
  const label = document.createElement('label');
  label.textContent = text;
  if (hint) {
    const small = document.createElement('small');
    small.className = 'settings-row-hint';
    small.textContent = hint;
    label.appendChild(small);
  }
  return label;
}

export function switchRow(id: string, text: string, checked: boolean, onChange: (on: boolean) => void, hint?: string): HTMLLabelElement {
  const row = document.createElement('label');
  row.className = 'settings-switch-row';
  const span = document.createElement('span');
  span.className = 'settings-switch-text';
  span.textContent = text;
  if (hint) {
    const small = document.createElement('small');
    small.className = 'settings-row-hint';
    small.textContent = hint;
    span.appendChild(small);
  }
  const input = uiInput('checkbox');
  input.id = id;
  input.checked = checked;
  input.onchange = () => onChange(input.checked);
  row.append(span, input);
  return row;
}

export function rangeRow(
  label: string, id: string, min: number, max: number, step: number, value: number,
  format: (value: number) => string, onChange: (value: number) => void, hint?: string,
): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'settings-section';
  const name = settingLabel(label, hint);
  name.htmlFor = id;
  const control = document.createElement('div');
  control.className = 'settings-range';
  const slider = uiInput('range', 'settings-slider');
  slider.id = id;
  slider.min = String(min);
  slider.max = String(max);
  slider.step = String(step);
  slider.value = String(value);
  const output = document.createElement('output');
  output.setAttribute('for', id);
  function render() {
    const v = slider.valueAsNumber;
    output.value = format(v);
    slider.setAttribute('aria-valuetext', output.value);
    slider.style.setProperty('--position', 100 * (v - min) / (max - min) + '%');
  }
  render();
  slider.oninput = () => {
    render();
    onChange(slider.valueAsNumber);
  };
  control.append(slider, output);
  row.append(name, control);
  return row;
}

// Keep the disclosure state across settings-window rebuilds. Rows remain
// directly searchable and can be revealed from Modified without cloning.
const expanded = new Set<string>();
export function advancedRows(key: string, label: string, summary: string, rows: HTMLElement[]) {
  for (const row of rows) row.classList.add('settings-advanced-row');
  const toggle = uiButton('settings-advanced-toggle');
  toggle.innerHTML = '<span class="settings-advanced-chevron" aria-hidden="true"></span><span></span><small class="settings-row-hint"></small>';
  toggle.children[1].textContent = label;
  toggle.children[2].textContent = summary;
  toggle.setAttribute('aria-expanded', String(expanded.has(key)));
  toggle.onclick = () => {
    if (expanded.has(key)) expanded.delete(key);
    else expanded.add(key);
    toggle.setAttribute('aria-expanded', String(expanded.has(key)));
  };
  return [toggle, ...rows];
}
