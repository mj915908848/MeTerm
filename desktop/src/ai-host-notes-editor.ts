import { supportsHostMemory } from './app-state';
import { createMemoryEditor } from './ai-host-memory-editor';
import { t } from './i18n';
import { getHostNotes, HOST_NOTES_MAX_CHARS, setHostNotes } from './ai-host-notes';

// Both the AI popover and Settings use this factory. Keep the legacy
// plain-text editor on platforms without structured host memory.
export function createHostNotesEditor(
  key: string,
  opts: { maxHeight: number; onCleared?: () => void; autofocus?: boolean },
): HTMLDivElement & { save: () => boolean | void } {
  if (supportsHostMemory) return createMemoryEditor(key, opts);
  const wrap = document.createElement('div') as HTMLDivElement & { save: () => void };
  wrap.className = 'ai-host-notes-editor';

  const area = document.createElement('textarea');
  area.className = 'ai-host-notes-textarea';
  area.maxLength = HOST_NOTES_MAX_CHARS;
  area.spellcheck = false;
  area.placeholder = t('aiHostNotesPlaceholder');
  area.value = getHostNotes(key);
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    area.addEventListener(type, (e) => {
      if (type === 'keydown' && (e as KeyboardEvent).key === 'Escape') return; // let the popover close
      e.stopPropagation();
    });
  }

  const count = document.createElement('div');
  count.className = 'ai-host-notes-count';

  const fit = () => {
    area.style.height = 'auto';
    area.style.height = `${Math.min(opts.maxHeight, Math.max(56, area.scrollHeight + 2))}px`;
    count.textContent = `${area.value.length} / ${HOST_NOTES_MAX_CHARS}`;
  };
  area.addEventListener('input', fit);

  let saved = area.value.trim();
  wrap.save = () => {
    const next = area.value.trim();
    if (next === saved) return;
    setHostNotes(key, area.value);
    saved = next;
    if (!next) opts.onCleared?.();
  };
  area.addEventListener('blur', () => wrap.save());

  wrap.append(area, count);
  requestAnimationFrame(() => {
    fit();
    if (opts.autofocus) {
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    }
  });
  return wrap;
}
