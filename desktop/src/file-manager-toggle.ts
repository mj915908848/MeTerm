import { DrawerManager } from './drawer';
import { SidebarManager } from './file-sidebar';
import { TerminalRegistry } from './terminal';
import { TabManager } from './tabs';
import { loadSettings, updateSettings } from './themes';

type FileMode = 'sidebar' | 'drawer';

// Changing the default in another tab must not hide an already open panel.
export function fileManagerModeFor(id: string): FileMode {
  if (SidebarManager.isOpen(id)) return 'sidebar';
  if (DrawerManager.isOpen(id)) return 'drawer';
  return loadSettings().fileManagerMode;
}

export function isFileManagerOpen(id: string): boolean {
  return SidebarManager.isOpen(id) || DrawerManager.isOpen(id);
}

function toggleMode(id: string, mode: FileMode): void {
  if (mode === 'sidebar') {
    if (!SidebarManager.has(id)) SidebarManager.create(id);
    const main = document.getElementById('main-content');
    if (main) SidebarManager.mountTo(id, main);
    SidebarManager.toggle(id);
  } else {
    const panel = document.getElementById('terminal-panel');
    if (panel) DrawerManager.mountTo(id, panel);
    DrawerManager.toggle(id);
  }
}

export function toggleFileManager(id: string, source: 'rail' | 'external' = 'external'): void {
  const toggle = () => toggleMode(id, fileManagerModeFor(id));
  // The rail owns its layout transaction and refresh.
  if (source === 'rail') return toggle();
  TerminalRegistry.withToolLayout(toggle);
  requestAnimationFrame(() => {
    import('./toolbar').then(({ renderToolbarActions }) => renderToolbarActions());
  });
}

export function switchFileManagerMode(id: string): void {
  if (TabManager.getActiveSessionId() !== id || !isFileManagerOpen(id)) return;
  const old = fileManagerModeFor(id);
  const next = old === 'sidebar' ? 'drawer' : 'sidebar';
  if (next === 'sidebar' && !SidebarManager.has(id) && !SidebarManager.create(id)) return;
  updateSettings({ fileManagerMode: next });
  TerminalRegistry.withToolLayout(() => {
    toggleMode(id, old);
    toggleMode(id, next);
  });
  document.dispatchEvent(new Event('file-panel-toggled'));
}
