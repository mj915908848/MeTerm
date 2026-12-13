import { confirm } from '@tauri-apps/plugin-dialog';
import { isMacPlatform, isWindowsPlatform, settings } from './app-state';
import { t } from './i18n';
import { showToast } from './notify';
import { TabManager } from './tabs';
import { decodeWorkspace, targets, type Layout, type Workspace } from './workspace-model';
import { restoreWorkspace, snapshot } from './workspace-sessions';
import './styles/workspaces.css';

const prefix = 'meterm-workspace-v1:';

function preview(layout: Layout): HTMLElement {
  const box = document.createElement('span');
  if (layout.type === 'leaf') {
    box.className = layout.focused ? 'ws-pane focused' : 'ws-pane';
  } else {
    box.className = 'ws-split';
    box.style.flexDirection = layout.direction === 'horizontal' ? 'row' : 'column';
    const a = preview(layout.children[0]);
    const b = preview(layout.children[1]);
    a.style.flex = String(layout.ratio);
    b.style.flex = String(1 - layout.ratio);
    box.append(a, b);
  }
  return box;
}

function button(text: string, action: () => void): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = text;
  el.onclick = action;
  return el;
}

export function openWorkspaces(): void {
  if ((!isWindowsPlatform && !isMacPlatform) || document.querySelector('dialog[open]')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'ws-dialog';
  dialog.setAttribute('aria-label', t('wsTitle'));
  const header = document.createElement('header');
  const title = document.createElement('strong');
  title.textContent = t('wsTitle');
  const close = button('×', () => dialog.close());
  close.setAttribute('aria-label', t('wsClose'));
  header.append(title, close);
  const hint = document.createElement('p');
  hint.textContent = t('wsHint');
  const form = document.createElement('form');
  const input = document.createElement('input');
  input.placeholder = t('wsName');
  input.setAttribute('aria-label', t('wsName'));
  input.maxLength = 64;
  input.required = true;
  const save = button(t('wsSave'), () => {});
  save.type = 'submit';
  save.className = 'ws-primary';
  input.disabled = save.disabled = !TabManager.tabs.length;
  form.append(input, save);
  const notice = document.createElement('div');
  notice.setAttribute('role', 'status');
  const list = document.createElement('section');
  const label = document.createElement('label');
  const directories = document.createElement('input');
  directories.type = 'checkbox';
  directories.disabled = !settings.shellHookInjection;
  label.append(directories, t('wsDirectory'));
  const report = (error: unknown) => { notice.textContent = error instanceof Error ? error.message : String(error); };

  function render(): void {
    list.replaceChildren();
    const keys = Object.keys(localStorage).filter(k => k.startsWith(prefix)).sort();
    if (!keys.length) list.textContent = t('wsEmpty');
    for (const key of keys) {
      const item = decodeWorkspace(localStorage.getItem(key) ?? '');
      const row = document.createElement('article');
      const desc = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = key.slice(prefix.length);
      const details = document.createElement('small');
      desc.append(name, details);
      if (item && prefix + item.name === key) {
        const paneList = item.tabs.flatMap(targets);
        const thumb = document.createElement('div');
        thumb.className = 'ws-thumb';
        thumb.append(preview(item.tabs[item.active]));
        const hosts = [...new Set(paneList.map(p => p.kind === 'local' ? t('statusLocal') : p.name))];
        details.textContent = item.tabs.length + ' ' + t('wsTabs') + ' · ' + paneList.length + ' ' + t('wsPanes') + ' · ' + hosts.join(', ');
        desc.title = paneList.map(p => p.kind === 'jump' ? p.account + '@' + p.address :
          (p.kind === 'local' ? t('statusLocal') : p.username + '@' + p.host) + ' ' + p.cwd).join('\n');
        row.append(thumb, desc, button(t('wsOpen'), () => {
          dialog.close();
          void restoreWorkspace(item, directories.checked).catch(error =>
            showToast({ title: t('wsFailed'), body: String(error) }));
        }));
      } else {
        details.textContent = t('wsInvalid');
        row.append(desc);
      }
      row.append(button(t('wsDelete'), async () => {
        if (!await confirm(t('wsConfirmDelete') + ' “' + name.textContent + '”', { kind: 'warning' })) return;
        try { localStorage.removeItem(key); render(); } catch (error) { report(error); }
      }));
      list.append(row);
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    try {
      const key = prefix + name;
      const workspace: Workspace = snapshot(name);
      if (localStorage.getItem(key) !== null && !await confirm(t('wsReplace') + ' “' + name + '”')) return;
      localStorage.setItem(key, JSON.stringify(workspace));
      input.value = '';
      notice.textContent = t('wsSaved') + ' · ' + name;
      render();
    } catch (error) { report(error); }
  };
  dialog.append(header, hint, form, notice, list, label);
  dialog.onclose = () => dialog.remove();
  dialog.addEventListener('keydown', e => e.stopPropagation());
  document.body.append(dialog);
  try { render(); } catch (error) { report(error); }
  dialog.showModal();
  if (!input.disabled) input.focus();
}
