// Store the part after the platform modifier, e.g. "Shift+P".
export const actions = {
  search: ['全局搜索', 'Global search'],
  workspaces: ['工作区', 'Workspaces'],
  find: ['搜索当前窗格', 'Find in current pane'],
  snippets: ['快捷命令', 'Command snippets'],
  broadcast: ['同步输入', 'Broadcast input'],
  help: ['命令帮助', 'Quick help'],
  horizontal: ['水平分屏', 'Split horizontally'],
  vertical: ['垂直分屏', 'Split vertically'],
  clear: ['清空终端', 'Clear terminal'],
  close: ['关闭窗格或标签', 'Close pane or tab'],
} as const;
export type Action = keyof typeof actions;
export type Bindings = Record<Action, string>;
export const actionIds = Object.keys(actions) as Action[];

export function defaults(mac: boolean): Bindings {
  return {
    search: 'Shift+P', workspaces: 'Shift+O', find: mac ? 'F' : 'Shift+F',
    snippets: 'Shift+S', broadcast: 'Shift+I', help: 'Shift+H',
    horizontal: 'D', vertical: 'Shift+D', clear: 'K', close: 'W',
  };
}

export function formatBinding(value: string, mac: boolean): string {
  return mac ? '⌘' + value.replace('Shift+', '⇧') : 'Ctrl+' + value;
}

function allowed(id: Action, value: string, mac: boolean): boolean {
  if (value === defaults(mac)[id]) return true;
  if (typeof value !== 'string' || !/^(Shift\+)?[A-Z]$/.test(value)) return false;
  // Native menu, clipboard, editing, Home search and system shortcuts.
  if (['Shift+C', 'Shift+V', 'Shift+Z', 'Shift+Q', 'Shift+T', 'Shift+W'].includes(value)) return false;
  if (value.startsWith('Shift+')) return true;
  return mac && !'ACVXZQNMHRTKEF'.includes(value);
}

export function conflict(map: Bindings, id: Action, value: string, mac: boolean): Action | 'reserved' | undefined {
  const owner = actionIds.find(other => other !== id && map[other] === value);
  if (owner) return owner;
  if (!allowed(id, value, mac)) return 'reserved';
}

// Never let invalid or duplicate persisted bindings shadow a different action.
export function bindings(overrides: Partial<Bindings> | undefined, mac: boolean): Bindings {
  const base = defaults(mac);
  if (!overrides) return base;
  const map = { ...base };
  for (const id of actionIds) {
    const value = overrides[id];
    if (value && allowed(id, value, mac)) map[id] = value;
  }
  return new Set(Object.values(map)).size === actionIds.length ? map : base;
}

export function shortcutLabel(id: Action, overrides: Partial<Bindings> | undefined, mac: boolean) {
  return formatBinding(bindings(overrides, mac)[id], mac);
}

export function chord(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, mac: boolean) {
  if (event.altKey || (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)) return '';
  return /^[a-z]$/i.test(event.key) ? (event.shiftKey ? 'Shift+' : '') + event.key.toUpperCase() : '';
}

export function resolveShortcut(event: Parameters<typeof chord>[0], overrides: Partial<Bindings> | undefined, mac: boolean) {
  const value = chord(event, mac);
  if (!value) return;
  const map = bindings(overrides, mac);
  return actionIds.find(id => map[id] === value);
}
