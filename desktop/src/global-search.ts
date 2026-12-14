import { confirm } from '@tauri-apps/plugin-dialog';
import { isGalleryView, isHomeView, settings } from './app-state';
import { TabManager } from './tabs';
import { TerminalRegistry } from './terminal';
import { DrawerManager } from './drawer';
import { toggleFileManager } from './file-manager-toggle';
import { AICapsuleManager } from './ai-capsule';
import { openSettings, showHomeView } from './view-manager';
import { renderTabs } from './tab-renderer';
import { runNewConnectionAction } from './connection-sidebar';
import { matchesSetting, preferences, searchTerms, type Preference } from './settings-catalog';
import { decodeWorkspace } from './workspace-model';
import { workspacePrefix, openWorkspaces } from './workspaces';
import { restoreWorkspace } from './workspace-sessions';
import { t } from './i18n';
import { showToast } from './notify';
import type { IconName } from './icons';

export interface Command {
  kind: 'command';
  label: string;
  iconName: IconName;
  terms: string;
  run: () => void | Promise<void>;
}

const recent: string[] = [];

// Build once per opening. Search names and static aliases, never command bodies.
export function searchCommands(): Command[] {
  const L = (zh: string, en: string) => settings.language === 'zh' ? zh : en;
  const commands: (Command & { priority: number })[] = [];
  function add(id: string, iconName: IconName, zh: string, en: string, action: Command['run'], aliases = '') {
    const run = () => {
      const index = recent.indexOf(id);
      if (index >= 0) recent.splice(index, 1);
      recent.unshift(id);
      recent.length = Math.min(8, recent.length);
      return action();
    };
    commands.push({ kind: 'command', iconName, label: L(zh, en),
      terms: searchTerms([zh, en, aliases].join(' ')), run,
      priority: recent.includes(id) ? recent.indexOf(id) : 8 });
  }
  add('ssh', 'plus', '新建 SSH 连接', 'New SSH connection', () => runNewConnectionAction('ssh'));
  add('local', 'terminal', '新建本地终端', 'New local terminal', () => runNewConnectionAction('local'));
  add('workspaces', 'gallery', '管理工作区', 'Manage workspaces', openWorkspaces);
  add('settings', 'settings', '打开设置', 'Open settings', () => openSettings());
  add('shortcuts', 'settings', '管理快捷键', 'Keyboard shortcuts', () => openSettings('shortcuts'), 'hotkeys 键位');
  add('ai', 'settings', 'AI 设置', 'AI settings', () => openSettings('ai'), '模型 model agent');
  add('snippets', 'settings', '管理快捷命令', 'Manage snippets', () => openSettings('terminal', 'snippet'));
  if (!isHomeView) add('home', 'home', '首页管理连接', 'Manage connections', () => { showHomeView(); renderTabs(); });
  const session = () => isHomeView || isGalleryView ? null : TabManager.getActiveSessionId();
  const id = session();
  if (id) {
    add('agent', 'terminal', '切换 AI 助手', 'Toggle AI Agent', () => {
      if (session() === id) AICapsuleManager.toggleChatSidebar(id);
    });
    if (DrawerManager.has(id)) add('files', 'server', '切换文件管理', 'Toggle file manager', () => {
      if (session() === id) toggleFileManager(id);
    }, 'sftp');
    for (const snippet of settings.commandSnippets ?? []) {
      if (!snippet.name.trim()) continue;
      add('cmd:' + snippet.id, 'terminal', '预览命令 · ' + snippet.name, 'Preview snippet · ' + snippet.name, async () => {
        const mt = TerminalRegistry.get(id);
        if (!mt || mt.ended || session() !== id) return;
        const broadcast = TabManager.getActiveTab()?.broadcastInput;
        const target = broadcast ? L('当前标签的所有窗格', 'all panes in this tab') : L('当前窗格', 'the current pane');
        const verb = snippet.run ? L('执行', 'Run in ') : L('插入', 'Insert into ');
        const prompt = L('确认在' + target + verb + '？', verb + target + '?');
        if (!await confirm(prompt + '\n\n' + snippet.command, { title: snippet.name, kind: 'warning' })) return;
        if (session() === id && TerminalRegistry.get(id) === mt && !mt.ended
          && TabManager.getActiveTab()?.broadcastInput === broadcast) {
          TerminalRegistry.typeIntoSession(id, snippet.command, snippet.run);
        }
      }, '快捷命令 command');
    }
  }
  for (const key of Object.keys(localStorage).filter(k => k.startsWith(workspacePrefix)).sort()) {
    const name = key.slice(workspacePrefix.length);
    add(key, 'gallery', '工作区 · ' + name, 'Workspace · ' + name, async () => {
      const item = decodeWorkspace(localStorage.getItem(key) ?? '');
      if (!item || item.name !== name) throw new Error(t('wsInvalid'));
      await restoreWorkspace(item, false);
    });
  }
  function setting(key: Preference, zh: string, en: string) {
    const pref = preferences[key];
    add(key, 'settings', '设置 · ' + zh, 'Settings · ' + en, () => openSettings(undefined, key),
      key + ' ' + ('keywords' in pref ? pref.keywords : ''));
  }
  setting('fontSize', '终端字号', 'Terminal font size');
  setting('fontFamily', '终端字体', 'Terminal font family');
  setting('colorScheme', '外观模式', 'Appearance');
  setting('opacity', '透明度', 'Opacity');
  setting('defaultShell', '默认 Shell', 'Default shell');
  setting('aiHistoryBudgetTokens', 'AI 上下文窗口', 'AI context window');
  setting('shellHookInjection', 'Shell Hook', 'Shell Hook');
  return commands.sort((a, b) => a.priority - b.priority);
}

export function filterCommands(commands: Command[], query: string, allowFallback = true): Command[] {
  if (!query) return commands;
  const matches = commands.filter(c => matchesSetting(c.terms, query));
  // Keep the full settings search reachable even for less common preferences.
  if (allowFallback && !matches.length && !query.includes(':')) {
    const label = settings.language === 'zh' ? '在设置中搜索' : 'Search settings';
    matches.push({ kind: 'command', label: label + ' · ' + query, iconName: 'settings', terms: '',
      run: () => openSettings(undefined, query) });
  }
  return matches;
}

export async function runCommand(command: Command): Promise<void> {
  try { await command.run(); }
  catch (error) { showToast({ title: command.label, body: String(error) }); }
}
