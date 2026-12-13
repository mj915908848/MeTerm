import { getLanguage, t } from './i18n';
import {
  fields, loadPreferences, savePreferences, PREFERENCES_KEY, PREFERENCE_LIMIT,
  type Preferences,
} from './ai-personal-preferences';

export function createPersonalPreferences(): HTMLElement {
  const zh = getLanguage() === 'zh';
  const labels = zh ? {
    enabled: '跨主机使用个人偏好',
    hint: '先保存，再开启共享。开启后，已保存的偏好会随本机所有主机的 AI 对话发给当前模型。请勿填写密钥。操作提醒不能替代权限规则。',
    replies: ['回复方式', '例如，用中文回答，先给结论，再解释原因。'],
    workflow: ['工作习惯', '例如，优先使用 Docker Compose，修改配置前先备份。'],
    precautions: ['操作提醒', '例如，重启服务前先说明影响并询问我。'],
    stale: '另一个窗口已更新偏好，请先复制草稿再重新加载。', reload: '重新加载',
    failed: '保存失败，请检查本地存储。', saved: '已保存', off: '已关闭共享，偏好仅保存在本机。',
    clear: '清空偏好', confirm: '再次点击清空', dirty: '有未保存的修改',
  } : {
    enabled: 'Use personal preferences across hosts',
    hint: 'Save preferences before enabling sharing. When enabled, saved preferences go to the current model in AI chats on all hosts from this device. Avoid secrets. Reminders do not enforce permissions.',
    replies: ['Replies', 'For example, lead with a short answer, then explain.'],
    workflow: ['Workflow', 'Prefer Docker Compose. Back up configuration files before editing.'],
    precautions: ['Reminders', 'Explain the impact and ask before restarting services.'],
    stale: 'Preferences changed in another window. Copy your draft before reloading.', reload: 'Reload',
    failed: 'Could not save. Check local storage.', saved: 'Saved', off: 'Sharing off. Preferences stay on this device.',
    clear: 'Clear preferences', confirm: 'Click again to clear', dirty: 'Unsaved changes',
  };
  const root = document.createElement('div');
  root.className = 'ai-personal';
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  const heading = document.createElement('label');
  heading.className = 'settings-switch-row';
  const title = document.createElement('span');
  title.className = 'settings-switch-text';
  title.textContent = labels.enabled;
  heading.append(title, toggle);
  const hint = document.createElement('div');
  hint.className = 'ai-host-notes-intro';
  hint.textContent = labels.hint;
  root.append(heading, hint);
  let snapshot = loadPreferences();
  let conflict = false;
  const inputs = fields.map(key => {
    const label = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = labels[key][0];
    const area = document.createElement('textarea');
    area.rows = 2;
    area.maxLength = PREFERENCE_LIMIT;
    area.className = 'ai-host-notes-textarea';
    area.placeholder = labels[key][1];
    const count = document.createElement('span');
    count.className = 'ai-host-notes-count';
    area.oninput = () => { disarm(); refresh(); };
    label.append(name, count, area);
    root.append(label);
    return { key, area, count };
  });
  const actions = document.createElement('div');
  actions.className = 'ai-memory-actions';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const button = (text: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ai-host-notes-link';
    b.textContent = text;
    actions.append(b);
    return b;
  };
  const clear = button(labels.clear);
  actions.append(status);
  const reload = button(labels.reload);
  const cancel = button(t('aiPermissionRuleCancel'));
  const save = button(t('aiPermissionRuleSave'));
  root.append(actions);
  let timer = 0;
  function disarm() {
    window.clearTimeout(timer);
    timer = 0;
    clear.textContent = labels.clear;
  }
  function refresh(message?: string) {
    const dirty = inputs.some(({ key, area }) => area.value !== snapshot.value[key]);
    for (const { area, count } of inputs) count.textContent = area.value.length + ' / ' + PREFERENCE_LIMIT;
    if (message === labels.stale) conflict = true;
    toggle.checked = conflict ? loadPreferences().value.enabled : snapshot.value.enabled;
    // Turning sharing off is always possible, including during an edit.
    toggle.disabled = !toggle.checked && (conflict || dirty || !fields.some(k => snapshot.value[k]));
    save.disabled = !dirty || conflict;
    cancel.hidden = !dirty;
    clear.disabled = conflict || (snapshot.revision === null && !dirty);
    reload.hidden = !conflict;
    status.textContent = conflict ? labels.stale : message ?? (dirty ? labels.dirty : '');
  }
  function reset(message?: string) {
    disarm();
    conflict = false;
    snapshot = loadPreferences();
    for (const { key, area } of inputs) area.value = snapshot.value[key];
    refresh(message);
  }
  function commit(value: Preferences, keepDraft = false) {
    disarm();
    try {
      snapshot = savePreferences(value, snapshot.revision);
      const message = snapshot.value.enabled ? labels.saved : labels.off;
      if (keepDraft) refresh(message);
      else reset(message);
    } catch (e) {
      refresh(e instanceof Error && e.message === 'stale' ? labels.stale : labels.failed);
    }
  }
  toggle.onchange = () => {
    // Disable the latest saved version without touching any draft in this window.
    if (!toggle.checked) snapshot = loadPreferences();
    commit({ ...snapshot.value, enabled: toggle.checked }, true);
  };
  save.onclick = () => {
    const next = { ...snapshot.value };
    for (const { key, area } of inputs) next[key] = area.value;
    commit(next);
  };
  clear.onclick = () => {
    if (timer) { commit({ enabled: false, replies: '', workflow: '', precautions: '' }); return; }
    clear.textContent = labels.confirm;
    timer = window.setTimeout(disarm, 3000);
  };
  cancel.onclick = reload.onclick = () => reset();
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    root.addEventListener(type, event => {
      event.stopPropagation();
      if (type === 'keydown' && !event.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        save.click();
      }
    });
  }
  const onStorage = (event: StorageEvent) => {
    if (!root.isConnected) { window.removeEventListener('storage', onStorage); return; }
    if (event.key !== PREFERENCES_KEY && event.key !== null) return;
    if (save.disabled && !conflict) reset();
    else refresh(labels.stale);
  };
  window.addEventListener('storage', onStorage);
  reset();
  return root;
}
