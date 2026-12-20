// Keep layout classes at the call site. All controls use native elements so
// keyboard activation, focus and disabled behaviour are handled by the webview.
export function uiButton(className = '', label?: string, click?: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  if (className) button.className = className;
  if (label !== undefined) button.textContent = label;
  if (click) button.onclick = click;
  return button;
}

export function actionButton(label: string, click: () => void) {
  return uiButton('', label, click);
}

export function uiInput(type = 'text', className = '') {
  const field = document.createElement('input');
  field.type = type;
  if (className) field.className = className;
  if (type === 'password') {
    field.autocapitalize = 'off';
    field.spellcheck = false;
  }
  return field;
}

export function uiDialog(className: string, title: string) {
  const dialog = document.createElement('dialog');
  dialog.className = className;
  dialog.setAttribute('aria-label', title);
  return dialog;
}

export function labelDialog(dialog: HTMLElement, title: string, urgent = false) {
  dialog.setAttribute('role', urgent ? 'alertdialog' : 'dialog');
  dialog.setAttribute('aria-label', title);
  dialog.tabIndex = -1;
}

export function menuDivider() {
  const divider = document.createElement('div');
  divider.className = 'custom-context-menu-divider';
  divider.setAttribute('role', 'separator');
  return divider;
}

/** Only pass markup from the application's icon registry. */
export function uiIconButton(className: string, glyph: string, label: string) {
  const button = uiButton(className);
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = glyph;
  return button;
}

export function setBusy(button: HTMLButtonElement, busy: boolean) {
  button.disabled = busy;
  button.setAttribute('aria-busy', String(busy));
}

export function uiMenu(className: string) {
  const menu = document.createElement('div');
  menu.className = className;
  menu.setAttribute('role', 'menu');
  // Keep navigation local to this menu. The owner handles Escape, selection
  // and restoring focus, including menus with document-level shortcuts.
  menu.onkeydown = event => {
    if (event.isComposing || event.defaultPrevented ||
        !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = Array.from(menu.querySelectorAll<HTMLElement>(
      ':scope > [role^="menuitem"]:not(:disabled,[aria-disabled=true],[hidden])',
    ));
    if (!items.length) return;
    event.preventDefault();
    event.stopPropagation();
    moveMenuFocus(items, event.key);
  };
  return menu;
}

export function menuButton(className: string, label?: string, disabled = false) {
  const item = uiButton(className, label);
  item.setAttribute('role', 'menuitem');
  item.disabled = disabled;
  return item;
}

export function moveMenuFocus(items: readonly HTMLElement[], key: string) {
  if (!items.length) return;
  const index = items.findIndex(item => item === document.activeElement);
  const last = items.length - 1;
  const next = key === 'Home' ? 0 : key === 'End' ? last
    : key === 'ArrowUp' ? (index <= 0 ? last : index - 1)
    : (index + 1) % items.length;
  items[next].focus();
}

export function labelDrawerDialog(overlay: HTMLElement) {
  const panel = overlay.querySelector<HTMLElement>('.drawer-modal');
  const title = panel?.querySelector('.drawer-modal-title')?.textContent;
  if (panel && title) labelDialog(panel, title);
}
