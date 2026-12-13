import { invoke } from '@tauri-apps/api/core';
import { confirm } from '@tauri-apps/plugin-dialog';
import { getLanguage } from './i18n';
import type { TabState } from './ai-capsule-types';
import type { ConversationHost } from './ai-conversation-host';

export interface FileSnapshot { before: string; after: string }
export type FileRecorder = (path: string, snapshot?: FileSnapshot | null) => void;

// Only live chat cards own snapshots. Never put file contents in Agent events,
// messages, history, hook payloads or attributes that get serialized.
const active = new WeakMap<Element, Map<HTMLElement, () => void>>();

export function createFileRecorder(
  state: TabState, host: ConversationHost, sessionId: string, pane: number,
  ownsSession: () => boolean, isTargetCurrent: () => boolean,
): FileRecorder {
  const zh = getLanguage() === 'zh';
  const label = host.kind === 'ssh' ? host.displayName : zh ? '本机' : 'Local';
  let group: HTMLElement | undefined;
  return (path, snapshot) => {
    try {
      const container = state.chatPanel?.querySelector('.ai-chat-messages');
      if (!container || !isTargetCurrent()) return;
      if (!group || !container.contains(group)) {
        group = document.createElement('section');
        group.className = 'ai-experience-card ai-file-changes';
        const title = document.createElement('strong');
        title.textContent = zh ? `文件变更 · ${label} · 窗格 ${pane}` : `File changes · ${label} · Pane ${pane}`;
        group.append(title);
        container.append(group);
      }
      const row = document.createElement('div');
      const name = document.createElement('span');
      name.textContent = path;
      const status = document.createElement('span');
      status.className = 'ai-host-notes-intro';
      row.append(name, status);
      group.insertBefore(row, group.children[1] ?? null);
      if (!snapshot) {
        status.textContent = zh ? '无可用快照' : 'No snapshot available';
        return;
      }
      const entries = active.get(container) ?? new Map<HTMLElement, () => void>();
      active.set(container, entries);
      const preview = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = zh ? '查看修改前后内容' : 'Compare before and after';
      preview.append(summary);
      preview.ontoggle = () => {
        preview.replaceChildren(summary);
        if (!preview.open || !snapshot) return;
        for (const [title, text] of [[zh ? '修改前' : 'Before', snapshot.before], [zh ? '修改后' : 'After', snapshot.after]]) {
          const heading = document.createElement('b');
          heading.textContent = title;
          const pre = document.createElement('pre');
          pre.textContent = text;
          preview.append(heading, pre);
        }
      };
      const undo = document.createElement('button');
      undo.className = 'ai-host-notes-link';
      undo.textContent = zh ? '撤销这次修改' : 'Undo this change';
      row.append(preview, undo);
      const release = (message: string) => {
        entries.delete(row);
        snapshot = null;
        preview.remove();
        undo.remove();
        status.textContent = message;
      };
      entries.set(row, () => release(zh ? '快照已过期' : 'Snapshot expired'));
      if (entries.size > 8) entries.values().next().value?.();
      undo.onclick = async () => {
        if (state.restoringFile || undo.disabled) return;
        const ready = () => {
          if (!row.isConnected || !ownsSession()) {
            status.textContent = zh ? '原会话已失效' : 'Original session unavailable';
            return false;
          }
          if (state.isStreaming || state.agentDone) {
            status.textContent = zh ? '请等待任务结束后再试' : 'Wait for the task to finish';
            return false;
          }
          return true;
        };
        if (!ready()) return;
        state.restoringFile = true;
        undo.disabled = true;
        try {
          const question = zh ? '恢复到此次修改前的内容？' : 'Restore the contents before this change?';
          if (!await confirm(`${question}\n\n${label}\n${path}`, { kind: 'warning' })) return;
          if (!ready() || !snapshot) return;
          const args = { path, content: snapshot.before, expectedContent: snapshot.after };
          if (host.kind === 'ssh') await invoke('sftp_write_file', { sessionId, ...args });
          else await invoke('agent_write_file', args);
          release(zh ? '已撤销' : 'Restored');
        } catch (error) {
          status.textContent = String(error).includes('file_version_conflict')
            ? (zh ? '文件已变化或无法核对，未覆盖' : 'File changed or unavailable. Nothing overwritten.')
            : (zh ? '无法确认恢复结果，请检查文件' : 'Unable to confirm restoration. Check the file.');
        } finally {
          state.restoringFile = false;
          undo.disabled = false;
        }
      };
    } catch {
      // A rendering failure cannot turn a successful write into a retry.
      console.warn('Could not display Agent file change');
    }
  };
}
