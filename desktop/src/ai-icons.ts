import { icon, type IconName } from './icons';
import type { PermissionMode } from './ai-permission-rules';

const tools: Record<string, IconName> = {
  run_command: 'terminal',
  read_terminal: 'textSelect',
  read_file: 'fileText',
  read_output: 'fileText',
  write_file: 'filePen',
  edit_file: 'filePen',
  list_files: 'folder',
  search_files: 'fileSearch',
  command_help: 'circleHelp',
  wait_for_user_input: 'messageCircle',
  read_screen: 'monitorCheck',
  todo_write: 'listChecks',
  save_host_note: 'notebookPen',
  upload_file: 'upload',
  download_file: 'download',
  list_directory: 'folderSearch',
  glob_search: 'fileSearch',
  grep_search: 'search',
  web_search: 'globe',
  type_text: 'shortcuts',
  press_keys: 'command',
  watch_terminal: 'monitor',
};
export const TOOL_COLORS: Record<string, string> = Object.fromEntries(
  Object.keys(tools).map(name => [name, 'var(--text-secondary)']),
);

export const STATUS_COLORS = {
  thinking: '#6B7280',  // gray
  confirm: '#EF4444',   // red
  success: '#22C55E',   // green
  error: '#EF4444',     // red
  warning: '#F59E0B',   // amber
} as const;

/** Shield colour per permission mode: green asks first, red runs freely. */
export const PERMISSION_MODE_COLORS: Record<PermissionMode, string> = {
  plan: '#3B82F6',       // blue   — read-only
  ask: '#22C55E',        // green  — confirm everything
  acceptSafe: '#F59E0B', // amber  — confirm risky actions
  acceptAll: '#EF4444',  // red    — confirm only destructive
  bypass: '#EF4444',     // red    — never asks
};

export function toolIcon(toolName: string, size = 16): string {
  return icon(Object.prototype.hasOwnProperty.call(tools, toolName) ? tools[toolName] : 'wrench', size);
}

export function statusIcon(status: 'success' | 'error' | 'warning', size = 14): string {
  const symbols = { success: 'circleCheck', error: 'circleX', warning: 'triangleAlert' } as const;
  return icon(symbols[status], size, '', STATUS_COLORS[status]);
}

// ─── Animated Icons ──────────────────────────────────────────────

/** Pulsing dot — used for "thinking" / "executing" states */
export function pulseIcon(color: string, size = 12): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 12 12" xmlns="http://www.w3.org/2000/svg">
    <circle cx="6" cy="6" r="3" fill="${color}">
      <animate attributeName="opacity" values="1;0.3;1" dur="1.4s" repeatCount="indefinite"/>
      <animate attributeName="r" values="3;4.5;3" dur="1.4s" repeatCount="indefinite"/>
    </circle>
  </svg>`;
}

/** Spinning loader — used for in-progress tool execution */
export function spinnerIcon(color: string, size = 14): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 14 14" xmlns="http://www.w3.org/2000/svg">
    <circle cx="7" cy="7" r="5" stroke="${color}" stroke-width="1.8" fill="none"
      stroke-dasharray="20 12" stroke-linecap="round">
      <animateTransform attributeName="transform" type="rotate"
        values="0 7 7;360 7 7" dur="0.75s" repeatCount="indefinite"/>
    </circle>
  </svg>`;
}

export function thinkingIcon(size = 16): string { return icon('brain', size); }

export function permissionModeIcon(mode: PermissionMode, size = 16): string {
  const shields: Record<PermissionMode, IconName> = {
    plan: 'shieldEllipsis', ask: 'shieldQuestionMark', acceptSafe: 'shieldCheck',
    acceptAll: 'shieldAlert', bypass: 'shieldOff',
  };
  return icon(shields[mode], size, '', PERMISSION_MODE_COLORS[mode]);
}

export function stopIcon(size = 14): string { return icon('square', size); }
export function approveIcon(size = 14): string { return icon('check', size); }
export function rejectIcon(size = 14): string { return icon('x', size); }
export function editIcon(size = 14): string { return icon('pencil', size); }
export function chevronIcon(direction: 'right' | 'down', size = 12): string {
  return icon(direction === 'right' ? 'chevronRight' : 'chevronDown', size);
}
