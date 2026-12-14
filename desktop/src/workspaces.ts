import { confirm } from '@tauri-apps/plugin-dialog';
import { isMacPlatform, isWindowsPlatform, settings } from './app-state';
import { t } from './i18n';
import { showToast } from './notify';
import { TabManager } from './tabs';
import { decodeWorkspace, targets, workspaceFromHosts, type WorkspaceHost, type HostLayout, type Layout, type Workspace } from './workspace-model';
import { restoreWorkspace, snapshot } from './workspace-sessions';
import './styles/workspaces.css';

export const workspacePrefix = 'meterm-workspace-v1:';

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

async function saveWorkspace(workspace: Workspace): Promise<boolean> {
  const key = workspacePrefix + workspace.name;
  if (localStorage.getItem(key) !== null && !await confirm(t('wsReplace') + ' “' + workspace.name + '”')) return false;
  localStorage.setItem(key, JSON.stringify(workspace));
  document.dispatchEvent(new Event('workspaces-changed'));
  return true;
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
    const keys = Object.keys(localStorage).filter(k => k.startsWith(workspacePrefix)).sort();
    if (!keys.length) list.textContent = t('wsEmpty');
    for (const key of keys) {
      const item = decodeWorkspace(localStorage.getItem(key) ?? '');
      const row = document.createElement('article');
      const desc = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = key.slice(workspacePrefix.length);
      const details = document.createElement('small');
      desc.append(name, details);
      if (item && workspacePrefix + item.name === key) {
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
        try {
          localStorage.removeItem(key);
          document.dispatchEvent(new Event('workspaces-changed'));
          render();
        } catch (error) { report(error); }
      }));
      list.append(row);
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    try {
      if (!await saveWorkspace(snapshot(name))) return;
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

/** Plan a workspace without first creating any live sessions. */
export function openHostWorkspace(hosts: WorkspaceHost[]): void {
  if ((!isWindowsPlatform && !isMacPlatform) || document.querySelector('dialog[open]')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'ws-dialog ws-hosts';
  dialog.setAttribute('aria-label', t('wsFromHosts'));
  const header = document.createElement('header');
  const title = document.createElement('strong');
  title.textContent = t('wsFromHosts') + ' · ' + hosts.length;
  const close = button('×', () => dialog.close());
  close.setAttribute('aria-label', t('wsClose'));
  header.append(title, close);
  const hint = document.createElement('p');
  hint.textContent = t('wsHostsHint');
  const choices = document.createElement('div');
  choices.className = 'ws-choices';
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', t('wsLayout'));
  const list = document.createElement('section');
  const form = document.createElement('form');
  const input = document.createElement('input');
  input.placeholder = t('wsName');
  input.setAttribute('aria-label', t('wsName'));
  input.maxLength = 64;
  input.required = true;
  const notice = document.createElement('div');
  notice.setAttribute('role', 'status');
  let mode: HostLayout = hosts.length > 2 ? 'grid' : 'pairs';
  const draft = () => workspaceFromHosts(input.value.trim() || t('wsFromHosts'), hosts, mode);
  const open = button(t('wsOpenNow'), () => {
    const item = draft();
    if (!item) { notice.textContent = t('wsInvalid'); return; }
    dialog.close();
    void restoreWorkspace(item, false).catch(error => showToast({ title: t('wsFailed'), body: String(error) }));
  });
  open.className = 'ws-primary';
  const save = button(t('wsSaveLayout'), () => {});
  save.type = 'submit';
  form.append(input, save, open);
  form.onsubmit = async event => {
    event.preventDefault();
    if (!input.value.trim()) { input.focus(); return; }
    const item = draft();
    if (!item) { notice.textContent = t('wsInvalid'); return; }
    save.disabled = true;
    try {
      if (await saveWorkspace(item)) notice.textContent = t('wsSaved') + ' · ' + item.name;
    } catch (error) { notice.textContent = String(error); }
    finally { save.disabled = false; }
  };
  const options = [['tabs', t('wsSeparate')], ['pairs', t('wsPairs')], ['grid', t('wsGrid')]] as const;
  const buttons = options.map(([value, label]) => button(label, () => { mode = value; render(); }));
  choices.append(...buttons);
  function render() {
    buttons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(options[i][0] === mode)));
    notice.textContent = '';
    list.replaceChildren();
    const item = draft();
    if (!item) { notice.textContent = t('wsInvalid'); return; }
    for (const [i, layout] of item.tabs.entries()) {
      const row = document.createElement('article');
      const thumb = document.createElement('div');
      thumb.className = 'ws-thumb';
      thumb.append(preview(layout));
      const desc = document.createElement('div');
      const tab = document.createElement('strong');
      tab.textContent = '#' + (i + 1);
      desc.append(tab);
      for (const target of targets(layout)) {
        if (target.kind !== 'ssh') continue;
        const line = document.createElement('small');
        line.textContent = target.name + ' · ' + target.username + '@' + target.host + ':' + target.port;
        line.title = line.textContent;
        desc.append(line);
      }
      row.append(thumb, desc);
      list.append(row);
    }
  }
  input.oninput = () => { notice.textContent = ''; };
  dialog.append(header, hint, choices, list, form, notice);
  dialog.onclose = () => dialog.remove();
  dialog.addEventListener('keydown', event => event.stopPropagation());
  document.body.append(dialog);
  render();
  dialog.showModal();
  input.focus();
}
