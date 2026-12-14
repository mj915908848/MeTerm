import { isMacPlatform as mac } from './app-state';
import { getLanguage } from './i18n';
import { actionIds, actions, bindings, chord, conflict, defaults, formatBinding, type Action } from './shortcuts';
import { createGroup, createPage, SETTINGS_ICONS, type SettingsPage } from './settings-layout';
import type { AppSettings } from './themes';

export function shortcutsPage(current: AppSettings, update: (patch: Partial<AppSettings>) => void): SettingsPage {
  const zh = getLanguage() === 'zh';
  const label = zh ? '快捷键' : 'Shortcuts';
  const name = (id: Action) => actions[id][zh ? 0 : 1];
  const initial = defaults(mac);
  let map = bindings(current.shortcuts, mac);
  const draw: Array<() => void> = [];
  const button = (text: string) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'settings-btn settings-btn-small';
    btn.textContent = text;
    return btn;
  };
  const all = button(zh ? '全部恢复默认' : 'Reset all');
  const save = (next: typeof map) => {
    const shortcuts = Object.fromEntries(actionIds.filter(id => next[id] !== initial[id]).map(id => [id, next[id]]));
    update({ shortcuts });
    map = next;
    for (const paint of draw) paint();
    all.disabled = !Object.keys(shortcuts).length;
  };
  all.disabled = actionIds.every(id => map[id] === initial[id]);
  all.onclick = async () => {
    const { confirm } = await import('@tauri-apps/plugin-dialog');
    if (await confirm(zh ? '恢复所有默认快捷键？' : 'Reset all shortcuts to their defaults?') && all.isConnected) save(initial);
  };
  const intro = document.createElement('div');
  intro.className = 'settings-section';
  const tip = document.createElement('label');
  const combo = mac ? '⌘ / ⌘⇧' : 'Ctrl+Shift';
  tip.textContent = zh ? `点击键位后按 ${combo} 和字母，Esc 取消。` : `Select a binding and press ${combo} with a letter. Esc cancels.`;
  intro.append(tip, all);
  const rows = actionIds.map(id => {
    const row = document.createElement('div');
    row.className = 'settings-section';
    const title = document.createElement('label');
    title.textContent = name(id);
    const hint = document.createElement('span');
    hint.className = 'settings-row-hint';
    hint.setAttribute('role', 'status');
    title.appendChild(hint);
    const controls = document.createElement('div');
    controls.className = 'binding-controls';
    const record = button('');
    const reset = button(zh ? '恢复' : 'Reset');
    reset.setAttribute('aria-label', reset.textContent + ' ' + name(id));
    const paint = () => {
      delete record.dataset.recording;
      record.textContent = formatBinding(map[id], mac);
      record.setAttribute('aria-label', name(id) + ' ' + record.textContent);
      reset.disabled = map[id] === initial[id];
      row.dataset.binding = [actions[id].join(' '), '快捷键 shortcuts hotkeys', record.textContent,
        (mac ? 'Cmd+' : 'Ctrl+') + map[id]].join(' ');
      hint.textContent = reset.disabled ? '' : (zh ? '默认 ' : 'Default ') + formatBinding(initial[id], mac);
    };
    paint();
    draw.push(paint);
    const assign = (value: string) => {
      const owner = conflict(map, id, value, mac);
      if (owner) {
        hint.textContent = owner === 'reserved'
          ? (zh ? '保留或不支持的组合键，请换一个。' : 'Reserved or unsupported. Try another combination.')
          : (zh ? '已用于' : 'Already used by ') + name(owner);
        return;
      }
      save({ ...map, [id]: value });
    };
    reset.onclick = () => assign(initial[id]);
    record.onclick = () => {
      record.focus();
      record.dataset.recording = 'true';
      record.textContent = zh ? '请按组合键…' : 'Press keys…';
      hint.textContent = zh ? '按 Esc 取消' : 'Esc to cancel';
    };
    record.onblur = () => { if (record.dataset.recording) paint(); };
    record.onkeydown = e => {
      if (!record.dataset.recording || e.key === 'Tab') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { paint(); return; }
      if (e.repeat || e.isComposing || ['Meta', 'Control', 'Alt', 'Shift'].includes(e.key)) return;
      assign(chord(e, mac));
    };
    controls.append(record, reset);
    row.append(title, controls);
    return row;
  });
  const fixed = document.createElement('label');
  fixed.textContent = zh ? '固定快捷键' : 'Fixed shortcuts';
  const help = document.createElement('span');
  help.className = 'settings-row-hint';
  const mod = mac ? '⌘' : 'Ctrl+';
  help.textContent = zh ? `首页搜索 ${mod}K · 新建终端 ${mod}T · 设置 ${mod}, · 切换标签 Ctrl+Tab`
    : `Home search ${mod}K · New terminal ${mod}T · Settings ${mod}, · Switch tabs Ctrl+Tab`;
  fixed.appendChild(help);
  const footer = document.createElement('div');
  footer.appendChild(fixed);
  return { key: 'shortcuts', label, icon: SETTINGS_ICONS.shortcuts, searchable: true,
    el: createPage(label, [createGroup(label, [intro, ...rows, footer])]) };
}
