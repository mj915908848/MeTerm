import { icon, type IconName } from './icons';
import { shortcutLabel, type Action } from './shortcuts';
import { settings, isMacPlatform, supportsConnectionWorkflow } from './app-state';

export function sessionMenu(menu: HTMLElement, anchor?: HTMLElement) {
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
  const dismiss = () => {
    controller.abort();
    anchor?.setAttribute('aria-expanded', 'false');
    menu.remove();
  };
  function open() {
    const previous = anchor ?? document.activeElement;
    anchor?.setAttribute('aria-expanded', 'true');
    document.body.append(menu);
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.max(6, Math.min(rect.left, innerWidth - rect.width - 6)) + 'px';
    menu.style.top = Math.max(6, Math.min(rect.top, innerHeight - rect.height - 6)) + 'px';
    const opts = { signal: controller.signal, capture: true };
    window.addEventListener('blur', dismiss, { signal: controller.signal });
    document.addEventListener('pointerdown', e => {
      if (!menu.contains(e.target as Node) && !anchor?.contains(e.target as Node)) dismiss();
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
    const first = anchor && menu.querySelector<HTMLButtonElement>('button:enabled');
    (first ?? menu).focus({ preventScroll: true });
  }
  return { addItem, addDivider, open, dismiss };
}
