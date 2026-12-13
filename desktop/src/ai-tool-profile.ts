import type { ToolHandler } from './ai-tools-core';

export type ToolProfile = 'full' | 'explain' | 'files' | 'inspect' | 'plan';

// Route only clear, standalone requests. This is a relevance filter, never
// an authorization decision. Never classify tool output, memory or history.
export function requestProfile(request: string): ToolProfile {
  const text = request.trim();
  if (!text || text.length > 360 || /[\r\n;；]|然后|并且|顺便|再帮|以及|\b(then|also)\b/i.test(text)) return 'full';
  // An explicit read-only request may include reporting instructions and
  // prohibitions. Keep those out of the action-verb check.
  if (/^(?:请|帮我)?只读(?:检查|巡检|排查|分析)|^read[- ]only (?:check|inspection|diagnosis)\b|\. read only\./i.test(text)) {
    const actions = text.replace(/(?:^|。)(?:不要|禁止|请勿)[^。]*。?$/u, '')
      .replace(/\. do not [^.]+\.?$/i, '');
    return /修改|写入|重启|删除|安装|上传|下载|修复|备忘|记住|\b(edit|write|restart|delete|install|upload|download|fix|save)\b/i.test(actions)
      ? 'full' : 'inspect';
  }
  if (/[。!！]|\band\b/i.test(text)) return 'full';
  const term = '[a-zA-Z][a-zA-Z0-9_.+-]{0,48}';
  if (new RegExp('^(?:(?:请)?(?:解释一下|解释|什么是)\\s*' + term + '|' + term +
    '\\s*是什么|(?:what is|explain|define)\\s+(?:an?\\s+)?' + term + ')[?？.]?$', 'i').test(text)
    && !/\b(this|that|it|here|error|output|status|problem|failure|log|these|above)\b/i.test(text)) return 'explain';
  if (/并(?:修改|删除|保存|重启|写入|执行|上传|下载)/.test(text)) return 'full';
  if (/^(?:请|帮我)?(?:读取|查看|读一下|看一下)\s*(?:文件\s*)?(?:[./~]|[a-z]:[\\/])[^\s，,]+$|^(?:read|show|inspect) (?:file )?(?:[./~]|[a-z]:[\\/])[^\s，,]+$/i.test(text)) return 'files';
  return 'full';
}

export function followUpProfile(profile: ToolProfile): ToolProfile {
  return profile === 'plan' ? 'plan' : 'full';
}

export function planToolAllowed(name: string, handler?: Pick<ToolHandler, 'isConcurrencySafe'>): boolean {
  return !!handler?.isConcurrencySafe || name === 'todo_write';
}

const lookup = new Set(['command_help', 'web_search']);
const files = new Set(['read_file', 'list_directory', 'glob_search', 'grep_search', 'read_output', 'todo_write']);
const observation = new Set(['run_command', 'watch_terminal', 'read_screen', 'read_terminal', 'wait_for_user_input', 'search_history']);

export function profileAllows(profile: ToolProfile, name: string, handler?: Pick<ToolHandler, 'isConcurrencySafe'>): boolean {
  switch (profile) {
    case 'full': return true;
    case 'plan': return planToolAllowed(name, handler);
    case 'explain': return lookup.has(name);
    case 'files': return files.has(name);
    case 'inspect': return files.has(name) || lookup.has(name) || observation.has(name);
  }
}
