import type { SettingsSelect } from './custom-select';

/** Keep preview buttons bound to the same reset and sync logic as other selects. */
export function swatches(kind: 'scheme' | 'accent', options: { value: string; label: string; selected: boolean }[]): SettingsSelect {
  const el = document.createElement('div');
  el.className = 'settings-select swatches ' + kind;
  const buttons = new Map<string, HTMLButtonElement>();
  let current = '';
  const api: SettingsSelect = {
    el, onchange: null,
    get value() { return current; },
    set value(next) {
      current = next;
      buttons.forEach((button, key) => button.setAttribute('aria-pressed', String(key === next)));
    },
    addOption(value, label, selected) {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = label;
      button.setAttribute('aria-label', label);
      button.dataset.choice = value;
      if (kind === 'scheme') button.textContent = label;
      button.onclick = () => {
        if (current === value) return;
        api.value = value;
        api.onchange?.();
      };
      buttons.set(value, button);
      el.append(button);
      api.value = selected ? value : current;
    },
  };
  options.forEach(option => api.addOption(option.value, option.label, option.selected));
  return api;
}
