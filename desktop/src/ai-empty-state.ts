import { uiButton } from './ui-controls';
import { icon, type IconName } from './icons';
// ─── AI Empty State ─────────────────────────────────────────
// Contextual welcome block rendered in the chat messages container
// when the conversation has no messages yet. Shows:
//
//   1) Context header — a single line with connection type,
//      working directory, Git branch and hook status.
//   2) Quick-prompt pills — 2-4 buttons whose content depends on
//      the terminal state (error in recent output → "explain it",
//      git repo → "git status", package.json → "npm scripts", etc.).
//      Number of slots adapts to panel width.
//
// On click, a quick prompt is sent directly via the caller-supplied
// onSend callback. The empty-state element is auto-removed when the
// first real message is appended (see removeEmptyState).

import { invoke } from '@tauri-apps/api/core';
import { getLanguage, t } from './i18n';
import { gatherContext } from './ai-agent-context';
import { TerminalRegistry } from './terminal';
import type { AICapsuleInstance } from './ai-capsule-types';

// ─── Project hint detection ─────────────────────────────────

interface ProjectHints {
  isGit: boolean;
  gitBranch?: string;
  hasPackageJson: boolean;
  hasCargoToml: boolean;
  hasDockerfile: boolean;
  hasCompose: boolean;
  hasGoMod: boolean;
  hasPyproject: boolean;
}

const EMPTY_HINTS: ProjectHints = {
  isGit: false,
  hasPackageJson: false,
  hasCargoToml: false,
  hasDockerfile: false,
  hasCompose: false,
  hasGoMod: false,
  hasPyproject: false,
};

interface AgentReadResult {
  content: string | null;
  size: number;
  is_binary: boolean;
  too_large: boolean;
}

/**
 * Best-effort probe of a handful of project-marker files in the CWD.
 * Runs entirely locally and only when the session is NOT an SSH
 * session (remote paths can't be read by the local Rust command).
 * Every probe is wrapped in a try/catch — missing files are normal.
 */
function detectProjectHints(cwd: string, isSSH: boolean): Promise<ProjectHints> {
  if (!cwd || isSSH) return Promise.resolve(EMPTY_HINTS);
  const pending = probes.get(cwd);
  if (pending) return pending;
  const request = readProjectHints(cwd).finally(() => probes.delete(cwd));
  probes.set(cwd, request);
  return request;
}

const probes = new Map<string, Promise<ProjectHints>>();
async function readProjectHints(cwd: string): Promise<ProjectHints> {

  const tryRead = async (rel: string): Promise<string | null> => {
    try {
      const path = cwd.endsWith('/') ? `${cwd}${rel}` : `${cwd}/${rel}`;
      const r = await invoke<AgentReadResult>('agent_read_file', {
        path,
        maxBytes: 1024,
        workspaceRoot: cwd,
        approvedCanonicalPath: null,
      });
      return r.content ?? '';
    } catch {
      return null;
    }
  };

  const [gitHead, pkg, cargo, dockerfile, compose, gomod, pyproject] = await Promise.all([
    tryRead('.git/HEAD'),
    tryRead('package.json'),
    tryRead('Cargo.toml'),
    tryRead('Dockerfile'),
    tryRead('docker-compose.yml'),
    tryRead('go.mod'),
    tryRead('pyproject.toml'),
  ]);

  const hints: ProjectHints = { ...EMPTY_HINTS };
  if (gitHead !== null) {
    hints.isGit = true;
    const m = gitHead.match(/ref:\s+refs\/heads\/(.+)/);
    if (m) hints.gitBranch = m[1].trim();
  }
  hints.hasPackageJson = pkg !== null;
  hints.hasCargoToml = cargo !== null;
  hints.hasDockerfile = dockerfile !== null;
  hints.hasCompose = compose !== null;
  hints.hasGoMod = gomod !== null;
  hints.hasPyproject = pyproject !== null;
  return hints;
}

// ─── Error / activity classifier ────────────────────────────
//
// Walk the tail of the recent output and try to recognize a specific
// failure signature. When found, the empty-state renderer can offer a
// highly-targeted prompt (e.g. "did you mean `git`?" for a mistyped
// command) instead of the generic "explain the last error".

type ActivityKind =
  | 'error_command_not_found'
  | 'error_permission_denied'
  | 'error_no_such_file'
  | 'error_connection_refused'
  | 'error_syntax'
  | 'error_generic'
  | 'none';

interface ActivityClassification {
  kind: ActivityKind;
  /** Command name / file path / host — whatever the error is about. */
  subject?: string;
  /** The raw line that matched (trimmed). */
  line?: string;
}

const SHELL_PROMPT_TAIL_RE = /[$#%>»]\s*$/;

function classifyRecentActivity(recentOutput: string): ActivityClassification {
  if (!recentOutput) return { kind: 'none' };
  const rawLines = recentOutput.split('\n').filter((l) => l.trim().length > 0);
  // Scan the LAST ~15 lines in reverse — the freshest error wins.
  const tail = rawLines.slice(-15).reverse();
  for (const raw of tail) {
    const line = raw.trim();
    // Skip bare shell prompts ($, %, #, > tails).
    if (SHELL_PROMPT_TAIL_RE.test(line) && line.length < 40) continue;

    // ── command not found (bash / zsh / fish / powershell) ──
    let m: RegExpMatchArray | null;
    if (
      (m = line.match(/command not found:\s*([A-Za-z0-9_.\-/]+)/i)) ||
      (m = line.match(/([A-Za-z0-9_.\-/]+):\s*command not found/i)) ||
      (m = line.match(/Unknown command[:\s]+['"]?([A-Za-z0-9_.\-/]+)['"]?/i))
    ) {
      return { kind: 'error_command_not_found', subject: m[1], line };
    }
    // PowerShell: "foo: The term 'foo' is not recognized"
    if ((m = line.match(/The term '([^']+)' is not recognized/i))) {
      return { kind: 'error_command_not_found', subject: m[1], line };
    }

    // ── permission denied ──
    if (/permission denied/i.test(line)) {
      return { kind: 'error_permission_denied', line };
    }

    // ── no such file ──
    if (
      (m = line.match(/no such file or directory[:\s]*['"]?([^'"\n]*?)['"]?$/i))
    ) {
      const subj = m[1]?.trim();
      return {
        kind: 'error_no_such_file',
        subject: subj && subj.length > 0 ? subj : undefined,
        line,
      };
    }

    // ── network / connection issues ──
    if (
      /connection (?:refused|timed out)|couldn['']t connect|unable to connect|could not resolve host/i.test(line)
    ) {
      return { kind: 'error_connection_refused', line };
    }

    // ── syntax errors ──
    if (/syntax error|unexpected token|parse error/i.test(line)) {
      return { kind: 'error_syntax', line };
    }

    // ── fallback generic error ──
    if (/\b(error|failed|fatal|panic|traceback)\b/i.test(line)) {
      return { kind: 'error_generic', line };
    }
  }
  return { kind: 'none' };
}

/** Format a template string with `{0}` / `{1}` placeholders. */
function fmt(tpl: string, ...args: string[]): string {
  return tpl.replace(/\{(\d+)\}/g, (_, i) => args[Number(i)] ?? '');
}

// ─── Inline bilingual strings ───────────────────────────────
//
// We keep these in-module (rather than i18n.ts) because there are a
// lot of them and they're only referenced here. Flipping language
// lives behind the `pick()` helper below.

interface Strings {
  greeting: string;
  hookOk: string;
  hookMissing: string;
  // Quick-prompt labels
  explainError: string;
  summarizeRecent: string;
  serverHealth: string;
  gitStatus: string;
  npmScripts: string;
  cargoCheck: string;
  goBuild: string;
  pyDeps: string;
  dockerStatus: string;
  listDir: string;
  diskUsage: string;
  processes: string;
  // Quick-prompt actual prompts (sent to LLM)
  explainErrorPrompt: string;
  summarizeRecentPrompt: string;
  serverHealthPrompt: string;
  gitStatusPrompt: string;
  npmScriptsPrompt: string;
  cargoCheckPrompt: string;
  goBuildPrompt: string;
  pyDepsPrompt: string;
  dockerStatusPrompt: string;
  listDirPrompt: string;
  diskUsagePrompt: string;
  processesPrompt: string;
  // Error-specific (tailored) labels / prompts — `{0}` = subject.
  errCmdNotFoundLabel: string;
  errCmdNotFoundPrompt: string;
  errCmdNotFoundUnknownLabel: string;
  errCmdNotFoundUnknownPrompt: string;
  errPermDeniedLabel: string;
  errPermDeniedPrompt: string;
  errNoFileLabel: string;
  errNoFilePrompt: string;
  errNoFileUnknownPrompt: string;
  errConnLabel: string;
  errConnPrompt: string;
  errSyntaxLabel: string;
  errSyntaxPrompt: string;
}

const STRINGS_EN: Strings = {
  greeting: 'Quick actions',
  hookOk: 'shell hook active',
  hookMissing: 'no shell hook',
  explainError: 'Explain the last error',
  summarizeRecent: 'Summarize what I just did',
  serverHealth: 'Check server health',
  gitStatus: 'Git status',
  npmScripts: 'Show npm scripts',
  cargoCheck: 'Run cargo check',
  goBuild: 'Build the Go project',
  pyDeps: 'Show Python dependencies',
  dockerStatus: 'Docker status',
  listDir: 'List this directory',
  diskUsage: 'Disk usage',
  processes: 'Top processes',
  explainErrorPrompt: 'Look at my recent terminal output and explain what went wrong, then suggest how to fix it.',
  summarizeRecentPrompt: 'Summarize what I just did in this terminal in 2-3 sentences.',
  serverHealthPrompt: 'Check this server\'s load, memory, disk usage and any recent errors in the system logs.',
  gitStatusPrompt: 'Run git status and summarize the state of the repository.',
  npmScriptsPrompt: 'Show me the scripts defined in package.json and briefly explain what each one does.',
  cargoCheckPrompt: 'Run cargo check and report any warnings or errors.',
  goBuildPrompt: 'Run go build ./... and report any errors.',
  pyDepsPrompt: 'Show me the Python dependencies in pyproject.toml and their purposes briefly.',
  dockerStatusPrompt: 'Show me which Docker containers are running and their status.',
  listDirPrompt: 'List the contents of the current directory and briefly describe what this project looks like.',
  diskUsagePrompt: 'Check disk usage — which filesystems are most full, and what\'s taking up space in the home directory?',
  processesPrompt: 'Show me the top processes by CPU and memory usage.',
  errCmdNotFoundLabel: 'Fix "{0}"',
  errCmdNotFoundPrompt: 'I tried to run `{0}` and the shell says "command not found". Figure out what I probably meant: check PATH, common typos, and whether the tool is installed (and how to install it if not). Suggest the corrected command.',
  errCmdNotFoundUnknownLabel: 'Fix missing command',
  errCmdNotFoundUnknownPrompt: 'A command I just tried is reported as "not found". Look at my recent terminal output, figure out what I was trying to run, and tell me what the correct command / package is.',
  errPermDeniedLabel: 'Fix permission denied',
  errPermDeniedPrompt: 'I got a "permission denied" error. Look at my recent terminal output, figure out what path / operation was blocked, and tell me how to resolve it (sudo, chmod, chown, or switching to a writable location).',
  errNoFileLabel: 'Find missing file',
  errNoFilePrompt: 'The command says "{0}" does not exist. Help me find the correct path — search nearby directories, check for typos, and verify whether I need to create it.',
  errNoFileUnknownPrompt: 'The last command reported "no such file or directory". Figure out which file was missing and suggest how to fix it.',
  errConnLabel: 'Diagnose connection',
  errConnPrompt: 'I got a connection failure. Check whether the target service is running locally (ports, processes), whether the network can reach it, and suggest the most likely fix.',
  errSyntaxLabel: 'Fix syntax error',
  errSyntaxPrompt: 'I got a syntax error. Look at the recent output, show me the failing line, and tell me exactly what to fix.',
};

const STRINGS_ZH: Strings = {
  greeting: '快捷操作',
  hookOk: 'Shell hook 已生效',
  hookMissing: 'Shell hook 未注入',
  explainError: '解释刚才的错误',
  summarizeRecent: '总结我刚才做了什么',
  serverHealth: '检查服务器健康',
  gitStatus: 'Git 状态',
  npmScripts: '查看 npm 脚本',
  cargoCheck: '运行 cargo check',
  goBuild: '编译 Go 项目',
  pyDeps: '查看 Python 依赖',
  dockerStatus: 'Docker 状态',
  listDir: '看看这个目录',
  diskUsage: '磁盘占用',
  processes: '进程占用',
  explainErrorPrompt: '看一下我终端最近的输出，解释一下出了什么错，然后建议怎么修。',
  summarizeRecentPrompt: '用两三句话总结一下我刚才在这个终端里做了什么。',
  serverHealthPrompt: '检查一下这台服务器的负载、内存、磁盘使用情况以及系统日志里最近的错误。',
  gitStatusPrompt: '跑一下 git status 总结一下这个仓库的状态。',
  npmScriptsPrompt: '列出 package.json 里定义的 scripts 并简单说明每个脚本的用途。',
  cargoCheckPrompt: '运行 cargo check 报告任何警告或错误。',
  goBuildPrompt: '运行 go build ./... 报告任何错误。',
  pyDepsPrompt: '列出 pyproject.toml 里的 Python 依赖并简要说明它们的用途。',
  dockerStatusPrompt: '列一下当前正在运行的 Docker 容器和它们的状态。',
  listDirPrompt: '列出当前目录的内容，简要描述一下这个项目的结构。',
  diskUsagePrompt: '检查磁盘占用——哪个文件系统最满？家目录里哪些目录占得最多？',
  processesPrompt: '展示 CPU 和内存占用最高的几个进程。',
  errCmdNotFoundLabel: '修正 "{0}"',
  errCmdNotFoundPrompt: '我刚才输入的 `{0}` 命令报 "command not found"。帮我看看我可能想输入什么：检查 PATH、常见拼写错误、以及这个工具是否装了（没装的话怎么装），然后给我一个正确的命令。',
  errCmdNotFoundUnknownLabel: '修正找不到的命令',
  errCmdNotFoundUnknownPrompt: '我刚才运行的一个命令报 "not found"。看一下我的终端最近输出，推测我想跑什么，告诉我正确的命令或需要安装的包。',
  errPermDeniedLabel: '处理权限问题',
  errPermDeniedPrompt: '我遇到了 "permission denied" 错误。看一下终端最近的输出，搞清楚是哪个路径或操作被拒，然后告诉我应该怎么处理（sudo、chmod、chown，或者换到可写的位置）。',
  errNoFileLabel: '查找不存在的文件',
  errNoFilePrompt: '命令说 "{0}" 不存在。帮我找一下正确的路径——在附近的目录找找、看看是不是拼错了，或者判断我是不是需要新建它。',
  errNoFileUnknownPrompt: '最近一条命令报 "no such file or directory"。搞清楚是哪个文件找不到，然后告诉我怎么处理。',
  errConnLabel: '排查网络连接',
  errConnPrompt: '我遇到了连接失败。帮我检查：目标服务是否在本地运行（端口、进程）、网络能否到达、以及最可能的修复方式。',
  errSyntaxLabel: '修正语法错误',
  errSyntaxPrompt: '我遇到了语法错误。看一下最近的输出，指出出错那一行，然后告诉我具体怎么改。',
};

function pick(): Strings {
  return getLanguage() === 'zh' ? STRINGS_ZH : STRINGS_EN;
}

// ─── Quick-prompt selection ─────────────────────────────────

interface QuickPrompt {
  icon: IconName;
  label: string;
  prompt: string;
  priority: number;
}

function buildQuickPromptPool(
  recentOutput: string,
  isSSH: boolean,
  hints: ProjectHints,
): QuickPrompt[] {
  const S = pick();
  const pool: QuickPrompt[] = [];

  // ── Targeted error handling (highest priority) ──
  // The classifier recognizes a specific failure signature and we
  // generate a prompt that mentions the exact subject (the bad
  // command, the missing file, the refused host). A generic pool
  // prompt would force the agent to re-parse the screen to figure
  // out what to fix — pointless when we already know.
  const activity = classifyRecentActivity(recentOutput);
  switch (activity.kind) {
    case 'error_command_not_found': {
      if (activity.subject) {
        pool.push({
          icon: 'pencil',
          label: fmt(S.errCmdNotFoundLabel, activity.subject),
          prompt: fmt(S.errCmdNotFoundPrompt, activity.subject),
          priority: 110,
        });
      } else {
        pool.push({
          icon: 'pencil',
          label: S.errCmdNotFoundUnknownLabel,
          prompt: S.errCmdNotFoundUnknownPrompt,
          priority: 108,
        });
      }
      break;
    }
    case 'error_permission_denied': {
      pool.push({
        icon: 'lockKeyhole',
        label: S.errPermDeniedLabel,
        prompt: S.errPermDeniedPrompt,
        priority: 107,
      });
      break;
    }
    case 'error_no_such_file': {
      pool.push({
        icon: 'folder',
        label: S.errNoFileLabel,
        prompt: activity.subject
          ? fmt(S.errNoFilePrompt, activity.subject)
          : S.errNoFileUnknownPrompt,
        priority: 106,
      });
      break;
    }
    case 'error_connection_refused': {
      pool.push({
        icon: 'globe',
        label: S.errConnLabel,
        prompt: S.errConnPrompt,
        priority: 105,
      });
      break;
    }
    case 'error_syntax': {
      pool.push({
        icon: 'triangleAlert',
        label: S.errSyntaxLabel,
        prompt: S.errSyntaxPrompt,
        priority: 104,
      });
      break;
    }
    case 'error_generic': {
      pool.push({
        icon: 'lightbulb',
        label: S.explainError,
        prompt: S.explainErrorPrompt,
        priority: 100,
      });
      break;
    }
    case 'none': {
      // No detected failure — fall back to recent-output summarization
      // if there's actually something to summarize.
      if (recentOutput && recentOutput.trim().length > 50) {
        pool.push({
          icon: 'clipboardList',
          label: S.summarizeRecent,
          prompt: S.summarizeRecentPrompt,
          priority: 85,
        });
      }
      break;
    }
  }

  if (isSSH) {
    pool.push({ icon: 'monitor', label: S.serverHealth, prompt: S.serverHealthPrompt, priority: 80 });
  }

  if (hints.isGit) {
    pool.push({ icon: 'gitBranch', label: S.gitStatus, prompt: S.gitStatusPrompt, priority: 70 });
  }
  if (hints.hasPackageJson) {
    pool.push({ icon: 'package', label: S.npmScripts, prompt: S.npmScriptsPrompt, priority: 65 });
  }
  if (hints.hasCargoToml) {
    pool.push({ icon: 'hammer', label: S.cargoCheck, prompt: S.cargoCheckPrompt, priority: 65 });
  }
  if (hints.hasGoMod) {
    pool.push({ icon: 'hammer', label: S.goBuild, prompt: S.goBuildPrompt, priority: 65 });
  }
  if (hints.hasPyproject) {
    pool.push({ icon: 'package', label: S.pyDeps, prompt: S.pyDepsPrompt, priority: 65 });
  }
  if (hints.hasDockerfile || hints.hasCompose) {
    pool.push({ icon: 'container', label: S.dockerStatus, prompt: S.dockerStatusPrompt, priority: 60 });
  }

  // Low-priority generic fallbacks — always present so there's
  // always something to click even in a pristine empty directory.
  pool.push({ icon: 'search', label: S.listDir, prompt: S.listDirPrompt, priority: 30 });
  pool.push({ icon: 'hardDrive', label: S.diskUsage, prompt: S.diskUsagePrompt, priority: 25 });
  pool.push({ icon: 'chartColumn', label: S.processes, prompt: S.processesPrompt, priority: 20 });

  pool.sort((a, b) => b.priority - a.priority);
  return pool;
}

/** Decide how many quick-prompt slots to show based on the panel
 * width. Wider panel → more pills; tiny panel → bare minimum. */
function slotCountForWidth(panelWidth: number): number {
  if (panelWidth >= 560) return 4;
  if (panelWidth >= 400) return 3;
  return 2;
}

// ─── DOM builders ───────────────────────────────────────────

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shortenPath(cwd: string): string {
  if (!cwd) return '';
  // Collapse $HOME prefix to ~ for readability. We can't read $HOME
  // from the browser directly — use a heuristic: any path starting
  // with /Users/<name>/ on macOS or /home/<name>/ on Linux.
  const m = cwd.match(/^(?:\/Users|\/home)\/[^/]+(\/.*)?$/);
  if (m) return '~' + (m[1] ?? '');
  return cwd;
}

// Bind once for the capsule manager, never retain individual panels.
export function bindShellHookBadge(lookup: (sessionId: string) => AICapsuleInstance | undefined): void {
  document.addEventListener('meterm-shell-hook-changed', ((event: CustomEvent<{ sessionId: string }>) => {
    const { sessionId } = event.detail;
    const badge = lookup(sessionId)?.chatPanel?.querySelector<HTMLElement>('.ai-empty-ctx-hook');
    if (badge) updateShellHookBadge(badge, sessionId);
  }) as EventListener);
}

function updateShellHookBadge(badge: HTMLElement, sessionId: string): void {
  const active = TerminalRegistry.get(sessionId)?.shellState.hookInjected;
  const S = pick();
  badge.className = active ? 'ai-empty-ctx-hook ok' : 'ai-empty-ctx-hook warn';
  badge.title = active ? S.hookOk : S.hookMissing;
  badge.innerHTML = icon(active ? 'circleCheck' : 'circleAlert', 14);
}

function buildContextHeader(
  sessionId: string,
  hints: ProjectHints,
  ctx: ReturnType<typeof gatherContext>,
): HTMLElement {
  const row = document.createElement('div');
  row.className = 'ai-empty-context';

  const parts: string[] = [];

  // Connection indicator
  if (ctx.isSSH) {
    parts.push(`<span class="ai-empty-ctx-ico" aria-hidden="true">${icon('server', 14)}</span><span title="${escapeHtml(ctx.serverInfo || 'ssh')}">${escapeHtml(ctx.serverInfo || 'ssh')}</span>`);
  } else {
    parts.push(`<span class="ai-empty-ctx-ico" aria-hidden="true">${icon('terminal', 14)}</span><span>${escapeHtml(t('aiChatHostLocal'))}</span>`);
  }

  // CWD
  if (ctx.cwd) {
    parts.push(`<span class="ai-empty-ctx-sep">·</span><span class="ai-empty-ctx-cwd" title="${escapeHtml(ctx.cwd)}">${escapeHtml(shortenPath(ctx.cwd))}</span>`);
  }

  // Git branch
  if (hints.isGit && hints.gitBranch) {
    parts.push(`<span class="ai-empty-ctx-sep">·</span><span class="ai-empty-ctx-git">${icon('gitBranch', 13)} ${escapeHtml(hints.gitBranch)}</span>`);
  }

  parts.push('<span class="ai-empty-ctx-sep">·</span>');
  row.innerHTML = parts.join('');
  const badge = document.createElement('span');
  updateShellHookBadge(badge, sessionId);
  row.appendChild(badge);
  return row;
}

function buildGreeting(): HTMLElement {
  const S = pick();
  const el = document.createElement('div');
  el.className = 'ai-empty-greeting';
  el.textContent = S.greeting;
  return el;
}

function buildQuickPromptsRow(
  prompts: QuickPrompt[],
  onSend: (text: string) => void,
): HTMLElement {
  const row = document.createElement('div');
  row.className = 'ai-empty-prompts';
  for (const p of prompts) {
    const btn = uiButton('ai-empty-prompt-btn');
    btn.title = p.prompt;
    btn.innerHTML = `<span class="ai-empty-prompt-ico" aria-hidden="true">${icon(p.icon)}</span><span class="ai-empty-prompt-label">${escapeHtml(p.label)}</span>`;
    btn.addEventListener('click', () => onSend(p.prompt));
    row.appendChild(btn);
  }
  return row;
}

// ─── Public API ─────────────────────────────────────────────

/**
 * Render the empty-state block into the chat messages container if
 * (and only if) the container is empty. Safe to call repeatedly —
 * a previous empty-state element is removed before re-rendering.
 *
 * The onSend callback fires when the user clicks a quick-prompt
 * pill; it should dispatch the prompt text to the agent. The empty
 * state does NOT clear itself on click — the caller is responsible
 * for appending the user message and then calling removeEmptyState.
 */
export async function renderEmptyState(
  instance: AICapsuleInstance,
  onSend: (text: string) => void,
): Promise<void> {
  const panel = instance.chatPanel;
  if (!panel) return;
  const container = panel.querySelector('.ai-chat-messages') as HTMLElement | null;
  if (!container) return;

  // Remove any stale empty-state first.
  removeEmptyState(container);

  // Guard: only render when the container has no actual conversation.
  // We check for any child that ISN'T an empty-state element (already
  // removed above) — so any remaining children are real messages.
  if (container.children.length > 0) return;

  // Gather context synchronously; project-hint detection runs async
  // so the render is two-phase: placeholder first, pills filled in
  // when the probes return.
  const ctx = gatherContext(instance.sessionId, 5);

  const wrapper = document.createElement('div');
  wrapper.className = 'ai-empty-state';

  // Initial render with empty hints — the context header doesn't
  // need project detection, so it can show immediately.
  const headerHost = document.createElement('div');
  headerHost.className = 'ai-empty-header-host';
  headerHost.appendChild(buildContextHeader(instance.sessionId, EMPTY_HINTS, ctx));
  wrapper.appendChild(headerHost);

  const greeting = buildGreeting();
  greeting.hidden = true;
  wrapper.appendChild(greeting);

  const promptsHost = document.createElement('div');
  promptsHost.className = 'ai-empty-prompts-host';
  wrapper.appendChild(promptsHost);

  container.appendChild(wrapper);

  // Phase 2: async project hint detection and quick actions.
  detectProjectHints(ctx.cwd, ctx.isSSH)
    .then((hints) => {
      // If the empty state was removed while we were probing
      // (user sent a message), bail out silently.
      if (!wrapper.isConnected) return;

      // Refresh the context header now that we know the git branch.
      if (hints.gitBranch) headerHost.replaceChildren(buildContextHeader(instance.sessionId, hints, ctx));

      // Populate quick prompts.
      const panelW = panel.offsetWidth || window.innerWidth * 0.5;
      const slots = slotCountForWidth(panelW);
      const pool = buildQuickPromptPool(ctx.recentOutput, ctx.isSSH, hints);
      const picked = pool.slice(0, slots);
      greeting.hidden = !picked.length;

      promptsHost.innerHTML = '';
      promptsHost.appendChild(buildQuickPromptsRow(picked, (text) => {
        // Remove ourselves immediately so the click feels instant —
        // the caller's onSend will append a user message right after.
        removeEmptyState(container);
        onSend(text);
      }));

    })
    .catch(() => { /* ignore — empty prompts is a fine fallback */ });
}

/** Remove any empty-state block from the given messages container. */
export function removeEmptyState(container: HTMLElement): void {
  container.querySelector('.ai-empty-state')?.remove();
}
