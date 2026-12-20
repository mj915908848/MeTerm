import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import type { AICapsuleInstance } from './ai-capsule-types';
import { resultLabel, type CommandResult } from './command-tracker';
import { t } from './i18n';
import { notifyUser, showToast } from './notify';
import { TerminalRegistry } from './terminal';
import { lastCommandBlock } from './terminal-command-block';
import type { AppSettings } from './themes';

export function showResult(instance: AICapsuleInstance, result: CommandResult, settings: AppSettings): void {
  const label = resultLabel(result);
  const history = instance.element.querySelector<HTMLButtonElement>('.ai-bar-btn-history');
  if (history) {
    history.dataset.result = label;
    history.dataset.success = String(result.exitCode === 0);
    history.title = t('aiHistory') + ' · ' + label;
  }
  if (settings.commandNotifications && settings.enableTerminalNotifications && (result.durationMs ?? 0) >= 30_000) {
    void notifyUser({
      type: 'terminal-osc', id: 'command-' + instance.sessionId,
      title: t('commandDone'), body: instance.historyKey + ' · ' + label,
    });
  }
}

export function clearResult(instance: AICapsuleInstance): void {
  const history = instance.element.querySelector<HTMLButtonElement>('.ai-bar-btn-history[data-result]');
  if (!history) return;
  delete history.dataset.result;
  delete history.dataset.success;
  history.title = t('aiHistory');
}

function unavailable(): void {
  showToast({ title: t('aiHistory'), body: t('commandUnavailable') });
}

// Resolve markers lazily. Never store scrollback in history or attach it automatically.
export function addResultActions(
  parent: HTMLElement, instance: AICapsuleInstance, close: () => void, openChat: () => void,
): void {
  const mt = TerminalRegistry.get(instance.sessionId);
  const tracker = mt?.commandTracker;
  const result = tracker?.latest;
  if (!mt || !tracker || !result || tracker.running || mt.shellState.phase !== 'ready') return;

  // The host history is shared across panes. Show exactly which command
  // these pane-local actions refer to, even when another pane ran one later.
  const summary = document.createElement('span');
  summary.className = 'command-summary';
  summary.textContent = resultLabel(result) + '  ' + result.command;
  summary.title = result.command;
  parent.append(summary);

  const action = (label: string, handler: () => void) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.title = label + ' · ' + result.command;
    button.onclick = () => {
      if (TerminalRegistry.get(instance.sessionId) !== mt || mt.commandTracker !== tracker
        || tracker.latest !== result || tracker.running || mt.shellState.phase !== 'ready') return unavailable();
      handler();
    };
    parent.append(button);
  };
  const output = () => {
    const block = lastCommandBlock(mt);
    return block && !block.byAgent && block.command === result.command && block.exitCode === result.exitCode
      ? block.output : undefined;
  };
  action(t('commandCopyOutput'), () => {
    const text = output();
    if (!text) return unavailable();
    void writeText(text).then(() => showToast({ title: t('aiHistory'), body: t('commandCopied') }), unavailable);
  });
  // Only replay single-line commands in this pane, never via broadcast.
  if (!/[\x00-\x1f\x7f]/.test(result.command)) {
    action(t('commandRerun'), () => {
      if (mt.ended || mt.kicked || instance.lineBuffer || mt.terminal.buffer.active.type !== 'normal'
        || !(mt.transport?.connected || mt.ws?.readyState === WebSocket.OPEN)) return unavailable();
      close();
      TerminalRegistry.sendCommand(instance.sessionId, result.command);
      mt.terminal.focus();
    });
  }
  if (result.exitCode !== 0) {
    action(t('commandAnalyze'), () => {
      const tail = output()?.slice(-4000) ?? '';
      close();
      openChat();
      const input = instance.layoutMode === 'side' ? instance.sideInput
        : instance.element.querySelector<HTMLTextAreaElement>('.ai-bar-input');
      if (!input || !instance.chatOpen) return unavailable();
      const draft = [t('commandQuestion'), result.command, 'Exit: ' + result.exitCode, tail].join('\n');
      input.value = input.value ? input.value + '\n' + draft : draft;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
  }
}
