import { confirm } from '@tauri-apps/plugin-dialog';
import { jumpServerConfigMap, settings, sshConfigMap, supportsConnectionWorkflow } from './app-state';
import { TerminalRegistry } from './terminal';
import { TabManager } from './tabs';
import { sameConnection } from './connection-identity';
import type { SSHConnectionConfig } from './ssh';
import type { ConnectionItem } from './home-dashboard-left';
import { getShellType } from './ai-tools-core';
import { executeAgentCommand } from './ai-tools-shell';
import { isDangerousCommand, isExtremelyDangerous } from './ai-danger-patterns';
import { redactEvidence } from './ai-diagnosis';
import { readyForBatch, runBatch, validBatchCommand, type BatchRow, type BatchState } from './batch-model';
import './styles/workspaces.css';

const L = (zh: string, en: string) => settings.language === 'zh' ? zh : en;

function button(text: string, click: () => void) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = text;
  el.onclick = click;
  return el;
}

export function openBatchCommands(items: ConnectionItem[]): void {
  if (!supportsConnectionWorkflow || document.querySelector('dialog[open]') ||
    items.length < 2 || items.length > 64 || items.some(i => i.type !== 'ssh')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'ws-dialog batch-dialog';
  const title = L('批量操作', 'Batch commands');
  dialog.setAttribute('aria-label', title);
  const header = document.createElement('header');
  const heading = document.createElement('strong');
  heading.textContent = title;
  const closed = new AbortController();
  let pending = new AbortController();
  const close = button('×', () => dialog.close());
  close.setAttribute('aria-label', L('关闭', 'Close'));
  header.append(heading, close);
  const hint = document.createElement('p');
  hint.textContent = L(
    '使用每台主机最近访问的 SSH 窗格。仅向 Shell Hook 就绪且没有待输入内容的窗格发送单行命令。请勿输入密码或交互式命令。',
    'Uses the most recent SSH pane per host. Only idle prompts with a shell hook receive the command. Avoid secrets and interactive commands.');
  const input = document.createElement('textarea');
  input.rows = 2;
  input.spellcheck = false;
  input.placeholder = L('输入一条命令', 'Enter a single command');
  input.setAttribute('aria-label', input.placeholder);
  const summary = document.createElement('div');
  summary.setAttribute('role', 'status');
  const list = document.createElement('section');
  const actions = document.createElement('footer');
  const status: Record<BatchState, string> = {
    ready: L('就绪', 'Ready'), blocked: L('未发送', 'Not sent'), queued: L('排队中', 'Queued'),
    running: L('执行中', 'Running'), success: L('成功', 'Succeeded'), failed: L('失败', 'Failed'),
    unknown: L('请检查终端', 'Check terminal'),
  };
  let busy = false;
  let started = false;
  const seen = new Set<string>();
  const rows = items.map(item => {
    const config = item.raw as SSHConnectionConfig;
    const pane = item.sessions?.[0];
    const id = pane?.id ?? '';
    const mt = TerminalRegistry.get(id);
    const transport = mt?.transport;
    const ws = mt?.ws;
    const cwd = mt?.shellState.cwd;
    const lastInput = mt?.shellState.lastUserInputAt;
    const endpoint = JSON.stringify([config.host.toLowerCase(), config.port, config.username,
      config.proxyType, config.proxyHost, config.proxyPort, config.proxyUsername]);
    const duplicate = seen.has(endpoint);
    if (mt) seen.add(endpoint);
    const ready = () => {
      const live = sshConfigMap.get(id);
      return !duplicate && !!pane && readyForBatch(mt) && mt === TerminalRegistry.get(id)
        && mt.transport === transport && mt.ws === ws && mt.shellState.lastUserInputAt === lastInput
        && !!TabManager.locateSession(id) && !jumpServerConfigMap.has(id) && !!live && sameConnection(config, live);
    };
    const reason = duplicate ? L('重复目标', 'Duplicate target') : !mt ? L('未连接', 'Disconnected')
      : !mt.shellState.hookInjected ? L('需要 Shell Hook', 'Shell hook required')
      : L('窗格忙或已变化', 'Pane busy or changed');
    const row: BatchRow = {
      state: ready() ? 'ready' : 'blocked', ready,
      execute: (cmd, check) => executeAgentCommand(id, cmd, getShellType(id), 30, closed.signal, () => {
        if (mt?.shellState.cwd !== cwd || !dialog.open) throw new Error('Pane changed');
        check();
      }),
    };
    const article = document.createElement('article');
    const desc = document.createElement('div');
    const name = document.createElement('strong');
    const label = [item.name, item.detail, pane?.label, cwd].filter(Boolean).join(' · ')
      .replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g, ' ');
    name.textContent = label;
    const detail = document.createElement('small');
    const output = document.createElement('pre');
    const retry = button(L('重试', 'Retry'), () => { void run([row]); });
    desc.append(name, detail, output);
    article.append(desc, retry);
    list.append(article);
    const canRetry = () => row.state === 'failed' && ready() && mt?.shellState.cwd === cwd;
    return { row, label, canRetry, render() {
      article.dataset.state = row.state;
      const result = row.result;
      detail.textContent = status[row.state] + (row.state === 'blocked' ? ' · ' + reason
        : result ? ' · ' + (row.state === 'unknown' ? result.status : 'exit ' + result.exitCode) : '');
      output.hidden = !result?.output;
      if (result && output.dataset.rendered !== 'yes') {
        const text = redactEvidence(result.output);
        output.textContent = text.length > 8192 ? '…\n' + text.slice(-8192) : text;
        output.dataset.rendered = 'yes';
      }
      if (!result) delete output.dataset.rendered;
      retry.hidden = row.state !== 'failed';
      retry.disabled = busy;
    } };
  });
  const initial = rows.filter(r => r.row.state === 'ready').map(r => r.row);
  const submit = button(L('核对并执行', 'Review and run'), () => { void run(initial); });
  submit.className = 'ws-primary';
  const stop = button(L('停止后续发送', 'Stop pending'), () => { pending.abort(); render(); });
  const done = button(L('关闭', 'Close'), () => dialog.close());
  const retryFailed = button(L('仅重试失败主机', 'Retry failed hosts'), () => {
    if (busy) return;
    const targets = rows.filter(entry => entry.canRetry()).map(entry => entry.row);
    if (!targets.length) {
      summary.textContent = L('失败主机的窗格已变化或忙碌，未发送命令。',
        'Failed hosts are busy or have changed. No command sent.');
      return;
    }
    void run(targets);
  });
  actions.append(stop, done, retryFailed, submit);
  const notice = document.createElement('p');
  notice.textContent = L('停止或关闭不会终止已发送的命令。30 秒内未取得退出码时，请回到终端检查。',
    'Stopping or closing does not terminate sent commands. Check the terminal if no exit code arrives within 30 seconds.');
  function render() {
    for (const entry of rows) entry.render();
    const counts = new Map<BatchState, number>();
    for (const { row } of rows) counts.set(row.state, (counts.get(row.state) ?? 0) + 1);
    summary.textContent = [...counts].map(([state, n]) => status[state] + ' ' + n).join(' · ');
    input.readOnly = busy || started;
    retryFailed.hidden = busy || (counts.get('failed') ?? 0) < 2;
    submit.hidden = started;
    submit.disabled = busy || !initial.length || !validBatchCommand(input.value);
    stop.hidden = !busy || !started;
    stop.disabled = pending.signal.aborted;
  }
  async function run(selection: BatchRow[]) {
    if (busy || closed.signal.aborted) return;
    const cmd = input.value;
    pending = new AbortController();
    busy = true;
    render();
    try {
      await runBatch(selection, cmd, pending.signal, async () => {
        const targets = rows.filter(r => selection.includes(r.row)).map(r => r.label);
        const warning = isDangerousCommand(cmd) || isExtremelyDangerous(cmd)
          ? L('此命令可能造成破坏，请仔细核对。', 'Potentially destructive command. Review carefully.') + '\n' : '';
        const prompt = started
          ? L('上次执行可能已部分生效。确认在以下主机上重试？',
            'The previous run may have made partial changes. Retry on these hosts?')
          : L('确认执行？', 'Run this command?');
        const ok = await confirm(warning + prompt + '\n\n' + cmd
          + '\n\n' + targets.join('\n'), { title: title + ' · ' + targets.length, kind: 'warning' });
        if (!ok || !dialog.open || pending.signal.aborted) return false;
        started = true;
        return true;
      }, render);
    } catch {
      notice.textContent = L('无法确认操作，未发送命令。', 'Confirmation unavailable. Command not sent.');
    } finally {
      busy = false;
      render();
    }
  }
  input.oninput = () => {
    render();
    if (input.value && !validBatchCommand(input.value)) {
      summary.textContent = L('请输入单行命令，最多 2048 个字符，不含控制字符。',
        'Enter one line of up to 2048 characters without control characters.');
    }
  };
  dialog.append(header, hint, input, summary, list, notice, actions);
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.onclose = () => { pending.abort(); closed.abort(); dialog.remove(); };
  document.body.append(dialog);
  render();
  dialog.showModal();
  input.focus();
}
