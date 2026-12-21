import { uiButton } from './ui-controls';
import { icon as uiIcon } from './icons';
import { AICapsuleManager } from './ai-capsule';
import { createMemoryEditor } from './ai-host-memory-editor';
import { hostNotesKey, LOCAL_HOST_KEY } from './ai-host-notes';
import { isGalleryView, isHomeView, supportsConnectionWorkflow } from './app-state';
import { attachDockResizer, createDockHeader, loadDockWidth } from './dock-panel';
import { DrawerManager } from './drawer';
import { isFileManagerOpen, toggleFileManager } from './file-manager-toggle';
import { t } from './i18n';
import { ServerInfoPanel } from './server-info-panel';
import { TabManager, type Tab } from './tabs';
import { TerminalRegistry } from './terminal';

type Inspector = 'ai' | 'monitor' | 'notes';
type Tool = Inspector | 'files';
export type ToolButtons = Partial<Record<Tool | 'settings', HTMLButtonElement>>;
const selected = new WeakMap<Tab, Inspector>();
const drafts = new WeakMap<Tab, Map<string, ReturnType<typeof createMemoryEditor>>>();
let notes: HTMLElement | undefined;
let rail: HTMLElement | undefined;
let switching = false;
let refreshTools: (() => void) | undefined;

function notesKey(id: string): string | null {
  const drawer = DrawerManager.getInstance(id);
  if (!drawer) return null;
  const info = DrawerManager.getServerInfo(id);
  if (info) return hostNotesKey(true, info.host + ':' + info.port);
  // Missing remote metadata must never redirect a write to the local machine.
  return drawer.executorType === 'local' ? LOCAL_HOST_KEY : null;
}

function hideNotes() {
  if (!notes) return;
  notes.remove();
  notes = undefined;
  TerminalRegistry.resizeAll();
}

function showNotes(main: HTMLElement, tab: Tab, key: string, close: () => void) {
  let editors = drafts.get(tab);
  if (!editors) drafts.set(tab, editors = new Map());
  const existing = editors.get(key);
  if (existing && notes?.contains(existing)) return;
  const editor = existing?.hasDraft() ? existing : createMemoryEditor(key, { maxHeight: 465 });
  editors.set(key, editor);
  const title = t('aiHostNotesBtnTitle') + ' · ' + (key === LOCAL_HOST_KEY ? t('aiHostNotesLocal') : key);
  notes?.remove();
  notes = document.createElement('aside');
  notes.className = 'dock-panel terminal-notes';
  notes.style.width = loadDockWidth() + 'px';
  notes.setAttribute('aria-label', title);
  notes.append(createDockHeader(title, t('serverInfoPanelClose'), close), editor);
  attachDockResizer(notes, () => TerminalRegistry.resizeAll());
  main.appendChild(notes);
  TerminalRegistry.resizeAll();
}

// AI can open via a prompt and monitoring via its own panel.
// Prefer the newly opened tool over the previous selection on this tab.
function activeTool(tab: Tab, id: string): Inspector | undefined {
  const previous = selected.get(tab);
  const open: Inspector[] = [];
  if (AICapsuleManager.isChatSidebarOpen(id)) open.push('ai');
  if (ServerInfoPanel.isOpen()) open.push('monitor');
  return open.find(tool => tool !== previous) ?? open[0] ?? (previous === 'notes' ? previous : undefined);
}

function select(tab: Tab, id: string, tool?: Inspector) {
  switching = true;
  try {
    if (tool) selected.set(tab, tool);
    else selected.delete(tab);
    if (tool !== 'notes') hideNotes();
    if (tool !== 'monitor' && ServerInfoPanel.isOpen()) ServerInfoPanel.close();
    if (tool !== 'ai' && AICapsuleManager.isChatSidebarOpen(id)) AICapsuleManager.toggleChatSidebar(id);
  } finally {
    switching = false;
  }
}

// Search and the rail use the same transition. Resolve the active tool at
// invocation time so delayed commands cannot toggle a previous pane.
export function toggleTerminalTool(id: string, tool: Tool) {
  const refresh = refreshTools;
  const tab = TabManager.getActiveTab();
  if (!refresh || !tab || switching || isHomeView || isGalleryView || TabManager.getActiveSessionId() !== id) return;
  TerminalRegistry.withToolLayout(() => {
    if (tool === 'files') {
      toggleFileManager(id, 'rail');
      refresh();
      return;
    }
    const next = activeTool(tab, id) === tool ? undefined : tool;
    select(tab, id, next);
    if (next === 'ai') AICapsuleManager.toggleChatSidebar(id);
    if (next === 'monitor') ServerInfoPanel.toggle();
    refresh();
  });
}

export function renderTerminalTools(buttons: ToolButtons, refresh: () => void) {
  if (!supportsConnectionWorkflow || switching) return;
  const main = document.getElementById('main-content');
  const tab = TabManager.getActiveTab();
  const id = TabManager.getActiveSessionId();
  if (!main || !tab || !id || isHomeView || isGalleryView || !buttons.ai || id.startsWith('pending-')) {
    refreshTools = undefined;
    rail?.remove();
    rail = undefined;
    hideNotes();
    return;
  }
  refreshTools = refresh;
  if (!rail) {
    rail = document.createElement('nav');
    rail.className = 'terminal-tools';
    main.appendChild(rail);
    requestAnimationFrame(() => TerminalRegistry.resizeAll());
  }
  const key = notesKey(id);
  if (key) {
    const btn = uiButton('toolbar-action-btn');
    btn.title = t('aiHostNotesBtnTitle');
    btn.innerHTML = uiIcon('notebookPen', 16);
    buttons.notes = btn;
  }
  const active = activeTool(tab, id);
  select(tab, id, active);
  if (active === 'notes' && key) {
    showNotes(main, tab, key, () => toggleTerminalTool(id, 'notes'));
  } else hideNotes();

  const focused = rail.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.tool : null;
  rail.replaceChildren();
  for (const tool of ['ai', 'files', 'monitor', 'notes'] as const) {
    const btn = buttons[tool];
    if (!btn) continue;
    btn.dataset.tool = tool;
    btn.dataset.label = { ai: 'AI', files: t('railFiles'), monitor: t('railStats'), notes: t('railNotes') }[tool];
    const pressed = tool === 'files' ? isFileManagerOpen(id) : active === tool;
    btn.classList.toggle('active', pressed);
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', String(pressed));
    btn.onclick = () => {
      if (TabManager.getActiveTab() === tab) toggleTerminalTool(id, tool);
    };
    rail.appendChild(btn);
    if (focused === tool) btn.focus({ preventScroll: true });
  }
  if (buttons.settings) {
    buttons.settings.dataset.label = buttons.settings.title;
    rail.appendChild(buttons.settings);
  }
}
