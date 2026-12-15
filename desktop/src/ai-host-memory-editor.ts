import { getLanguage, t } from './i18n';
import { categories, type Category, type Change } from './ai-host-memory';
import { HOST_NOTES_MAX_CHARS, memorySnapshot, updateMemory } from './ai-host-notes';

export function createMemoryEditor(key: string, opts: {
  maxHeight: number; autofocus?: boolean; onCleared?: () => void;
}) {
  const zh = getLanguage() === 'zh';
  const labels = zh
    ? { pause: '暂停 AI 使用', resume: '恢复 AI 使用', paused: 'AI 已暂停',
        general: '常规', service: '服务', path: '路径', caution: '注意事项', experience: '经验',
        user: '手动', agent: 'AI', legacy: '旧版导入', edit: '编辑', pin: '置顶', unpin: '取消置顶',
        add: '添加', save: '保存', cancel: '取消', category: '分类', reload: '重新加载',
        single: '编辑时请输入一条非空备忘。', limit: '超出 4000 字符上限，请精简。', duplicate: '这条备忘已存在。',
        stale: '备忘已变化，请复制草稿后重新加载。', failed: '保存失败，请检查本地存储。' }
    : { pause: 'Pause for AI', resume: 'Resume for AI', paused: 'Paused for AI',
        general: 'General', service: 'Service', path: 'Path', caution: 'Caution', experience: 'Experience',
        user: 'Manual', agent: 'AI', legacy: 'Imported', edit: 'Edit', pin: 'Pin', unpin: 'Unpin',
        add: 'Add', save: 'Save', cancel: 'Cancel', category: 'Category', reload: 'Reload',
        single: 'Enter a single nonempty line.', limit: 'Shorten the notes to 4000 characters.', duplicate: 'Already saved.',
        stale: 'Notes changed. Copy your draft before reloading.', failed: 'Could not save. Check local storage.' };
  const wrap = Object.assign(document.createElement('div'), {
    save: (): boolean => true,
    hasDraft: () => editing !== null || input.value.length > 0,
  });
  wrap.className = 'ai-host-notes-editor ai-memory';
  const list = document.createElement('div');
  list.className = 'ai-memory-list';
  list.style.maxHeight = Math.min(340, Math.max(70, opts.maxHeight - 125)) + 'px';
  const input = document.createElement('textarea');
  input.className = 'ai-host-notes-textarea';
  input.rows = 2;
  input.placeholder = zh ? '添加主机备忘，每行一条' : 'Add host notes, one per line';
  input.setAttribute('aria-label', input.placeholder);
  const select = document.createElement('select');
  select.setAttribute('aria-label', labels.category);
  for (const category of categories) select.add(new Option(labels[category], category));
  const status = document.createElement('div');
  status.className = 'ai-memory-status';
  status.setAttribute('role', 'status');
  const count = document.createElement('span');
  count.className = 'ai-host-notes-count';

  function button(label: string, click: () => void) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ai-host-notes-link';
    b.textContent = label;
    b.onclick = click;
    return b;
  }

  let snapshot = memorySnapshot(key);
  let editing: number | null = null;
  const cancel = button(labels.cancel, () => reset());
  const submit = button(labels.add, () => { if (wrap.save()) input.focus(); });
  const controls = document.createElement('div');
  controls.className = 'ai-memory-actions';
  controls.append(select, count, cancel, submit);
  wrap.append(list, input, controls, status);

  function commit(change: Change): boolean {
    try {
      const text = updateMemory(key, change, snapshot.revision);
      reset();
      if (!text) opts.onCleared?.();
      return true;
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      status.textContent = code === 'duplicate' || code === 'single' || code === 'limit' || code === 'stale'
        ? labels[code] : labels.failed;
      if (code === 'stale') status.append(' ', button(labels.reload, reset));
      return false;
    }
  }
  wrap.save = () => {
    const category = select.value as Category;
    const text = input.value.trim();
    if (editing === null) return !text || commit({ kind: 'add', category, text });
    const old = snapshot.facts[editing];
    if (old.text === text && old.category === category) return true;
    return commit({ kind: 'edit', index: editing, category, text });
  };
  function sync() {
    const busy = editing !== null || !!input.value.trim();
    for (const b of list.querySelectorAll('button')) b.disabled = busy;
    wrap.classList.toggle('has-draft', busy);
    cancel.hidden = !busy;
    submit.textContent = editing === null ? labels.add : labels.save;
    submit.disabled = !input.value.trim();
    const lines = snapshot.facts.map(f => f.text);
    if (editing !== null) lines[editing] = input.value.trim();
    else if (busy) lines.push(input.value.trim());
    count.textContent = lines.join('\n').length + ' / ' + HOST_NOTES_MAX_CHARS;
  }
  function reset() {
    editing = null;
    input.value = '';
    select.value = 'general';
    status.textContent = '';
    snapshot = memorySnapshot(key);
    list.replaceChildren();
    snapshot.facts.forEach((fact, index) => {
      const row = document.createElement('div');
      row.className = 'ai-memory-row';
      row.classList.toggle('pinned', fact.pinned);
      const meta = document.createElement('div');
      meta.className = 'ai-memory-meta';
      const time = fact.updatedAt ? new Date(fact.updatedAt).toLocaleString() : '';
      meta.textContent = [fact.paused && labels.paused, labels[fact.category], labels[fact.origin], time].filter(Boolean).join(' · ');
      const body = document.createElement('div');
      body.textContent = fact.text;
      const actions = document.createElement('div');
      actions.className = 'ai-memory-actions';
      const pin = button(fact.pinned ? labels.unpin : labels.pin, () => commit({ kind: 'pin', index }));
      const edit = button(labels.edit, () => {
        editing = index;
        input.value = fact.text;
        select.value = fact.category;
        sync();
        input.focus();
      });
      let armed = false;
      const del = button(t('aiHostNotesDelete'), () => {
        if (armed) { commit({ kind: 'delete', index }); return; }
        armed = true;
        del.textContent = t('aiHostNotesDeleteConfirm');
        window.setTimeout(() => { armed = false; del.textContent = t('aiHostNotesDelete'); }, 3000);
      });
      const pause = button(fact.paused ? labels.resume : labels.pause, () => commit({ kind: 'pause', index }));
      pause.title = zh ? '仅影响后续发送的主机备忘，不会删除已有对话内容。'
        : 'Affects future host notes sent to AI. Existing conversation content stays unchanged.';
      actions.append(pin, pause, edit, del);
      row.append(meta, body, actions);
      list.append(row);
    });
    sync();
  }
  input.oninput = () => { status.textContent = ''; sync(); };
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    wrap.addEventListener(type, e => {
      if (e.key === 'Escape') return;
      e.stopPropagation();
      if (type === 'keydown' && !e.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        submit.click();
      }
    });
  }
  reset();
  if (opts.autofocus) requestAnimationFrame(() => input.focus());
  return wrap;
}
