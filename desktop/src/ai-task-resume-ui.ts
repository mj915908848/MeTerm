import { DIAGNOSIS } from './ai-diagnosis';
import { confirm } from '@tauri-apps/plugin-dialog';
import { getLanguage } from './i18n';
import type { AICapsuleInstance } from './ai-capsule-types';
import { conversationHostLabel, focusedRunTarget } from './ai-conversation-host-ui';
import { hostsMatch } from './ai-conversation-host';
import { interruptedRun } from './ai-task-resume';
import { isMacPlatform, isWindowsPlatform } from './app-state';

export const supportsTaskResume = isMacPlatform || isWindowsPlatform;

export function showResume(instance: AICapsuleInstance, send: (text: string) => boolean): void {
  const container = instance.chatPanel?.querySelector('.ai-chat-messages');
  if (!container || !supportsTaskResume) return;
  container.querySelector('.ai-task-resume')?.remove();
  const run = interruptedRun(instance.messages);
  if (!run || !instance.conversationHost) return;
  const zh = getLanguage() === 'zh';
  const card = document.createElement('section');
  card.className = 'ai-experience-card ai-task-resume';
  const title = document.createElement('strong');
  title.textContent = zh ? '上次任务未结束' : 'Unfinished task';
  const info = document.createElement('span');
  const todos = instance.agent.getTodos();
  const done = todos.filter(t => t.status === 'completed').length;
  const progress = todos.length ? (zh ? `计划已完成 ${done}/${todos.length} · ` : `Plan ${done}/${todos.length} complete · `) : '';
  info.textContent = progress + (zh
    ? `工具调用 ${run.count} 次，${run.unverified} 次需核实。请先检查实际状态，避免重复执行。`
    : `${run.count} tool calls, ${run.unverified} to verify. Check the actual state before repeating any action.`);
  const status = document.createElement('span');
  const button = document.createElement('button');
  button.className = 'ai-host-notes-link';
  button.textContent = zh ? '继续任务' : 'Resume task';
  const id = instance.currentConversationId;
  const current = () => card.isConnected && instance.currentConversationId === id
    && interruptedRun(instance.messages)?.turn === run.turn && !instance.agentDone
    && !instance.isStreaming && !instance.state.restoringFile
    && !instance.pendingImages.length && !instance.pendingAttachments.length;
  button.onclick = async () => {
    if (button.disabled) return;
    const target = focusedRunTarget(instance);
    const unavailable = zh ? '请检查目标主机、任务状态和待发送附件后重试。' : 'Check the host, running task and queued attachments.';
    if (!current() || !target || !hostsMatch(target.host, instance.conversationHost)) {
      status.textContent = unavailable;
      return;
    }
    button.disabled = true;
    try {
      const label = conversationHostLabel(target.host);
      const diagnosing = run.turn.content.startsWith(DIAGNOSIS);
      const prompt = diagnosing
        ? (zh ? `在 ${label} 的窗格 ${target.paneNumber} 继续诊断？本轮仍只分析，不执行操作。`
          : `Resume diagnosis on ${label}, pane ${target.paneNumber}? This turn remains analysis only.`)
        : zh
        ? `在 ${label} 的窗格 ${target.paneNumber} 继续？请确认账号和工作目录。命令和写入操作将再次请求授权。`
        : `Resume on ${label}, pane ${target.paneNumber}? Check the account and working directory. Commands and writes will require approval.`;
      if (!await confirm(prompt, { kind: 'warning' })) return;
      const live = focusedRunTarget(instance);
      if (!current() || !live || live.sessionId !== target.sessionId || live.paneNumber !== target.paneNumber
        || !hostsMatch(live.host, target.host) || !hostsMatch(live.host, instance.conversationHost)) {
        status.textContent = unavailable;
        return;
      }
      const request = zh
        ? '继续上次中断的任务。先检查当前环境、任务计划和已有结果，核实未确认的操作是否已经生效。跳过已完成的步骤，不要重放旧命令。无法判断时先询问我。'
        : 'Resume the interrupted task. Check the current environment, plan and recorded results first. Verify uncertain effects. Skip completed steps and do not replay old commands. Ask me if unsure.';
      const resumeDiagnosis = DIAGNOSIS + '\n' + (zh ? '根据已提供的证据继续诊断。' : 'Continue diagnosis using the evidence already provided.');
      if (!send(diagnosing ? resumeDiagnosis : request)) status.textContent = unavailable;
    } catch {
      status.textContent = unavailable;
    } finally {
      button.disabled = false;
    }
  };
  card.append(title, info, status, button);
  container.append(card);
}
