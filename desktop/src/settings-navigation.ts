/** Old tab names that links or callers may still pass. */
const LEGACY_TABS = { general: 'appearance', files: 'connections' } as const;

export function navigateSettings(panel: HTMLElement, tab: string) {
  const key = tab === 'general' || tab === 'files' ? LEGACY_TABS[tab] : tab;
  const buttons = panel.querySelectorAll<HTMLButtonElement>('.settings-nav-item');
  const target = Array.from(buttons).find(btn => btn.dataset.tab === key);
  if (!target) return false;
  target.click();
  if (tab === 'files') {
    // On first open the caller attaches the panel after construction.
    queueMicrotask(() => {
      if (panel.dataset.tab === key && panel.isConnected && !panel.classList.contains('settings-searching')) {
        panel.querySelector('#settings-files')?.scrollIntoView({ block: 'start' });
      }
    });
  }
  return true;
}
