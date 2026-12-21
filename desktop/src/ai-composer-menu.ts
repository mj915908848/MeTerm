// At most one transient composer menu owns document listeners at a time.
let active: { root: HTMLElement; close: () => void } | undefined;

export function dismissComposerMenu(owner?: HTMLElement): void {
  if (active && (!owner || owner.contains(active.root))) active.close();
}

export function bindComposerMenu(
  root: HTMLElement, trigger: HTMLButtonElement, list: HTMLElement,
  build: (close: () => void) => void, onOpen?: () => void, onClose?: () => void,
): void {
  trigger.setAttribute('aria-expanded', 'false');
  list.style.display = 'none';
  const toggle = () => {
    if (active?.root === root) return active.close();
    dismissComposerMenu();
    const controller = new AbortController();
    const close = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      active = undefined;
      const restore = list.contains(document.activeElement);
      trigger.setAttribute('aria-expanded', 'false');
      root.classList.remove('open');
      list.style.display = 'none';
      onClose?.();
      list.replaceChildren();
      if (restore) trigger.focus({ preventScroll: true });
    };
    build(close);
    active = { root, close };
    trigger.setAttribute('aria-expanded', 'true');
    root.classList.add('open');
    list.style.display = '';
    onOpen?.();
    const options = { signal: controller.signal, capture: true };
    const outside = (e: Event) => { if (!e.composedPath().includes(root)) close(); };
    document.addEventListener('click', outside, options);
    document.addEventListener('focusin', outside, options);
    document.addEventListener('keydown', e => {
      if (e.isComposing || e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      close();
    }, options);
    list.querySelector<HTMLButtonElement>('button.active, button[aria-pressed=true]')?.focus();
  };
  trigger.addEventListener('click', e => {
    e.stopPropagation();
    toggle();
  });
  root.addEventListener('keydown', e => {
    if (e.isComposing || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (active?.root !== root) return toggle();
    const items = Array.from(list.querySelectorAll('button'));
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
      : (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  });
}
