import { EXPERIENCE_LIMIT, safeLesson, suggestionsEnabled, type ExperienceDraft } from './ai-experience';
import { changeFacts } from './ai-host-memory';
import { memorySnapshot, updateMemory } from './ai-host-notes';
import { getLanguage } from './i18n';

// A transient review card. No tool or permission mode can click Save.
export function experienceCard(draft: ExperienceDraft, isCurrent: () => boolean): HTMLElement | null {
  const { key, text } = draft;
  if (!safeLesson(text) || !suggestionsEnabled() || !isCurrent()) return null;
  const snapshot = memorySnapshot(key);
  try {
    changeFacts(snapshot.facts, { kind: 'experience', text }, Date.now());
  } catch { return null; } // Already present, including an equivalent bullet.

  const zh = getLanguage() === 'zh';
  const card = document.createElement('section');
  card.className = 'ai-experience-card';
  const title = document.createElement('strong');
  const label = key === 'local' ? (zh ? '本机' : 'This computer') : key;
  title.textContent = (zh ? '经验建议 · ' : 'Suggested lesson · ') + label;
  const input = document.createElement('textarea');
  input.className = 'ai-host-notes-textarea';
  input.rows = 3;
  input.maxLength = EXPERIENCE_LIMIT;
  input.value = text;
  input.setAttribute('aria-label', title.textContent);
  const hint = document.createElement('div');
  hint.className = 'ai-host-notes-intro';
  hint.setAttribute('role', 'status');
  hint.textContent = zh ? '请核实内容并移除敏感信息。保存后 AI 会在此主机上参考这条经验。'
    : 'Check the facts and remove secrets. Saved lessons are shared with the model on this host.';
  const actions = document.createElement('div');
  actions.className = 'ai-memory-actions';
  const save = document.createElement('button');
  const discard = document.createElement('button');
  save.type = discard.type = 'button';
  save.className = discard.className = 'ai-host-notes-link';
  save.textContent = zh ? '保存到主机备忘' : 'Save to host notes';
  discard.textContent = zh ? '忽略' : 'Dismiss';
  discard.onclick = () => card.remove();
  save.onclick = () => {
    if (!card.isConnected || !isCurrent() || !suggestionsEnabled()) {
      hint.textContent = zh ? '请回到原主机和对话，并确认经验建议已开启。' : 'Return to the original host and chat with suggestions enabled.';
      return;
    }
    const edited = input.value.trim();
    if (!safeLesson(edited)) {
      hint.textContent = zh ? '请填写一行有效经验，移除疑似敏感内容。' : 'Use one nonempty line and remove possible secrets.';
      return;
    }
    try {
      updateMemory(key, { kind: 'experience', text: edited }, snapshot.revision);
      hint.textContent = (zh ? '经验已保存 · ' : 'Lesson saved · ') + label;
      card.replaceChildren(hint);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'stale') hint.textContent = zh ? '主机备忘已变化，请检查后手动添加。' : 'Notes changed. Review them and add the lesson manually.';
      else if (code === 'duplicate') hint.textContent = zh ? '已有相同备忘。' : 'Already saved.';
      else if (code === 'limit') hint.textContent = zh ? '超出主机备忘的 4000 字符上限。' : 'Host notes would exceed 4,000 characters.';
      else hint.textContent = zh ? '保存失败，请检查本地存储。' : 'Could not save. Check local storage.';
    }
  };
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    card.addEventListener(type, e => e.stopPropagation());
  }
  actions.append(discard, save);
  card.append(title, input, hint, actions);
  return card;
}
