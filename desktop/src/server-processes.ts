import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import type { ProcessInfo } from './protocol';
import { getLanguage, t } from './i18n';
import { filterProcesses, type SortKey } from './process-snapshot';

function button(label: string, click: () => void) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = label;
  el.onclick = click;
  return el;
}

function showSnapshot(title: string, content: HTMLElement) {
  const dialog = document.createElement('dialog');
  dialog.className = 'si-snapshot';
  dialog.setAttribute('aria-label', title);
  const header = document.createElement('header');
  header.textContent = title;
  header.append(button(getLanguage() === 'zh' ? '关闭' : 'Close', () => dialog.close()));
  dialog.append(header, content);
  dialog.onclose = () => dialog.remove();
  dialog.onkeydown = e => e.stopPropagation();
  document.body.append(dialog);
  dialog.showModal();
}

function details(p: ProcessInfo, stamp: string) {
  const zh = getLanguage() === 'zh';
  const body = document.createElement('div');
  const info = document.createElement('pre');
  info.textContent = [
    `${zh ? '用户' : 'User'}  ${p.user}`,
    `${zh ? '运行时间' : 'Elapsed'}  ${p.time || '—'}`,
    `CPU  ${p.cpu ?? '—'}%    ${t('processColMem')}  ${p.mem ?? '—'}`,
    '', p.command,
  ].join('\n');
  const status = document.createElement('small');
  status.setAttribute('role', 'status');
  const copy = async (value: string) => {
    try { await writeText(value); status.textContent = zh ? '已复制' : 'Copied'; }
    catch { status.textContent = zh ? '复制失败' : 'Copy failed'; }
  };
  body.append(info, button(zh ? '复制 PID' : 'Copy PID', () => copy(String(p.pid))),
    button(zh ? '复制命令' : 'Copy command', () => copy(p.command)), status);
  showSnapshot(`PID ${p.pid} · ${stamp}`, body);
}

type Metric = (value: number | null) => { text: string; high: boolean };

function createTable(body: HTMLElement, metric: Metric, expanded = false) {
  const zh = getLanguage() === 'zh';
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = zh ? '搜索进程、用户或 PID' : 'Process, user or PID';
  search.setAttribute('aria-label', search.placeholder);
  const toolbar = document.createElement('div');
  toolbar.className = 'si-proc-tools';
  toolbar.append(search);
  const header = document.createElement('div');
  header.className = 'si-proc si-proc-head';
  const list = document.createElement('div');
  list.className = 'si-proc-list';
  const caption = document.createElement('small');
  body.className = 'si-group si-table';
  body.append(toolbar, header, list, caption);
  let rows: ProcessInfo[] = [];
  let stamp = '';
  let key: SortKey | undefined;
  let descending = true;
  if (!expanded) toolbar.append(button(zh ? '放大' : 'Expand', () => {
    const content = document.createElement('div');
    const table = createTable(content, metric, true);
    table(rows, stamp, search.value, key, descending);
    showSnapshot(t('serverInfoProcesses') + ' · ' + stamp, content);
  }));
  const columns = [
    ['command', t('processColCommand')], ['cpu', t('processColCPU')], ['mem', t('processColMem')],
  ] as const;
  for (const [col, title] of columns) {
    header.append(button(title, () => {
      descending = key === col ? !descending : col !== 'command';
      key = col;
      render(true);
    }));
  }
  function render(reset: boolean) {
    const scroll = list.scrollTop;
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    const result = filterProcesses(rows, search.value, key, descending);
    columns.forEach(([col, label], i) => {
      header.children[i].textContent = label + (key === col ? (descending ? '↓' : '↑') : '');
    });
    const nodes = result.map(p => {
      const row = button('', () => details(p, stamp));
      row.className = 'si-proc';
      row.dataset.pid = String(p.pid);
      const name = document.createElement('span');
      name.className = 'si-proc-cmd';
      name.textContent = expanded ? `${p.pid}  ${p.user}  ${p.command}` : p.command;
      row.append(name);
      for (const value of [p.cpu, p.mem]) {
        const cell = document.createElement('span');
        const m = metric(value);
        cell.className = 'si-proc-num' + (m.high ? ' high-usage' : '');
        cell.textContent = m.text;
        row.append(cell);
      }
      return row;
    });
    list.replaceChildren(...nodes);
    if (focused) nodes.find(n => n.dataset.pid === focused.getAttribute('data-pid'))?.focus({preventScroll:true});
    list.scrollTop = reset ? 0 : scroll;
    caption.textContent = `${zh ? '采样' : 'Sample'} ${result.length}/${rows.length} · ${stamp}`;
    if (!result.length) list.textContent = zh ? '无匹配进程' : 'No matches';
  }
  search.oninput = () => render(true);
  return (next: ProcessInfo[], time: string, query = search.value, sort = key, desc = descending) => {
    rows = next;
    stamp = time;
    if (search.value !== query) search.value = query;
    key = sort;
    descending = desc;
    render(false);
  };
}

const tables = new WeakMap<HTMLElement, ReturnType<typeof createTable>>();

export function updateProcesses(box: HTMLElement, rows: ProcessInfo[] | null, ts: number, metric: Metric) {
  box.hidden = !rows;
  if (!rows) return;
  let update = tables.get(box);
  if (!update) {
    box.firstElementChild!.textContent = t('serverInfoProcesses');
    update = createTable(box.lastElementChild as HTMLElement, metric);
    tables.set(box, update);
  }
  update(rows, new Date(ts).toLocaleTimeString());
}
