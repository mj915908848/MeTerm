import type { AppSettings } from './themes';
import type { SettingsSelect } from './custom-select';

// Only explicitly registered preferences are eligible for comparison and reset.
// Credentials, editable documents and permission grants have their own workflows.
interface Definition {
  id?: string;
  common?: boolean;
  keywords?: string;
  fallback?: boolean;
}
export const preferences = {
  colorScheme: { common: true, keywords: 'theme dark light 深色 浅色 外观 主题' },
  accentColor: { keywords: 'accent 强调色' },
  terminalThemeDark: { keywords: 'palette 配色' },
  terminalThemeLight: { keywords: 'palette 配色' },
  uiFontFamily: {},
  opacity: { id: 'opacity-slider', common: true, keywords: '透明度 transparency' },
  backgroundImageStrength: { id: 'bg-strength-slider', keywords: 'wallpaper 壁纸' },
  enableVibrancy: { id: 'vibrancy-toggle', keywords: 'glass blur 毛玻璃 模糊' },
  aiBarOpacity: { id: 'ai-bar-opacity-slider' },
  fontSize: { id: 'font-slider', common: true, keywords: '字号 字体大小 zoom' },
  fontFamily: { common: true, keywords: '字体 字型 typeface' },
  cjkFontFamily: { keywords: '中文 汉字 Chinese' },
  fontWeight: {},
  enableNerdFont: { id: 'nerd-font-toggle' },
  enableLigatures: { id: 'ligatures-toggle' },
  fontSharpness: { id: 'sharpness-toggle' },
  encoding: {},
  defaultShell: { common: true, keywords: 'bash zsh powershell' },
  terminalScrollback: { keywords: '回滚 缓冲区 buffer history' },
  terminalCursorStyle: {},
  terminalRightClick: {},
  terminalCursorBlink: { id: 'terminal-cursor-blink' },
  copyOnSelect: { id: 'terminal-copy-on-select', common: true, keywords: 'clipboard 剪贴板' },
  macOptionIsMeta: { id: 'mac-option-meta' },
  enableTerminalNotifications: { id: 'terminal-notifications-toggle' },
  fileLinkSkipConfirm: { id: 'file-link-confirm-toggle' },
  tldrEnabled: { id: 'tldr-enable' },
  cmdCompletionEnabled: { id: 'cmd-completion-enable', common: true, keywords: 'autocomplete 自动补全' },
  shellHookInjection: { id: 'shell-hook-enable', common: true, keywords: '批量操作 batch integration' },
  commandTracking: { id: 'command-tracking', fallback: true },
  commandNotifications: { id: 'command-notifications', fallback: false },
  fileManagerMode: { keywords: 'sftp 侧栏 sidebar' },
  rememberDrawerLayout: { id: 'remember-drawer-layout' },
  fileManagerFontSize: { id: 'fm-font-slider' },
  fileOpenPreference: {},
  autoNewSession: { id: 'auto-new-session-toggle' },
  rememberWindowSize: { id: 'remember-window-size' },
  sshTabTitleMode: {},
  enableThumbnail: { id: 'enable-thumbnail-toggle' },
  previewRefreshRate: {},
  autoOpenAiOnConnect: { id: 'auto-open-ai-toggle' },
  autoRestoreAiHistoryOnConnect: { id: 'auto-restore-ai-history-toggle' },
  aiMaxTokens: { id: 'ai-tokens-slider', keywords: '最大输出 回复长度 output limit' },
  aiEnableThinking: { id: 'ai-enable-thinking' },
  aiThinkingBudget: {},
  aiAgentMaxIterations: { id: 'ai-iter-slider', keywords: '步骤 轮数 steps' },
  searxngEnabled: { id: 'searxng-enable', keywords: '联网搜索 web search' },
  aiSaveChatHistory: { id: 'ai-save-chat-history' },
  aiChatHistoryLimit: {},
  aiTemperature: { id: 'ai-temp-slider' },
  aiHistoryBudgetTokens: { id: 'ai-history-budget-slider', common: true, keywords: '上下文 自动压缩 context window compact tokens 75%' },
  aiContextLines: { id: 'ai-context-slider' },
} satisfies Partial<Record<keyof AppSettings, Definition>>;

export type Preference = keyof typeof preferences;
const controls = new Map<string, Preference>();
for (const key of Object.keys(preferences) as Preference[]) {
  const { id }: Definition = preferences[key];
  if (id) controls.set(id, key);
}

const selects = new WeakMap<HTMLElement, { key: Preference; select: SettingsSelect }>();
export function registerSelect(key: Preference, select: SettingsSelect): void {
  selects.set(select.el, { key, select });
}

export function preferenceFor(row: HTMLElement) {
  const element = row.querySelector<HTMLElement>('.settings-select');
  const binding = element ? selects.get(element) : undefined;
  const select = binding?.select;
  const input = row.querySelector<HTMLInputElement>('input[id]');
  const key = binding?.key ?? (input && controls.get(input.id));
  if (!key) return;
  const definition: Definition = preferences[key];
  return { key, ...definition, select, restore(value: string | number | boolean) {
    if (select) {
      select.value = String(value);
      select.onchange?.();
    } else if (input?.type === 'checkbox') {
      input.checked = key === 'fileLinkSkipConfirm' ? !value : !!value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (input?.type === 'range') {
      if (key === 'aiAgentMaxIterations') {
        const unlimited = row.querySelector<HTMLInputElement>('#ai-iter-unlimited')!;
        unlimited.checked = false;
        input.disabled = false;
      }
      input.value = String(key === 'aiTemperature' ? Number(value) * 10 : value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  } };
}

export function searchTerms(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[-_]+/g, ' ').trim();
}

/** Combine words across category, label and aliases. Allow ordered abbreviations within one word. */
export function matchesSetting(index: string, query: string): boolean {
  return searchTerms(query).split(/\s+/).every(term => {
    if (term === 'ai') return /\bai(?:\b|bar|agent|enable|history)/.test(index);
    if (index.includes(term)) return true;
    if (!/^[a-z]{3,}$/.test(term)) return false;
    return index.split(/[^a-z]+/).some(word => {
      if (word[0] !== term[0]) return false;
      let i = 0;
      for (const c of word) if (c === term[i]) i++;
      return i === term.length;
    });
  });
}
