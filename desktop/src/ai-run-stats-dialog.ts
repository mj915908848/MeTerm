import { getLanguage } from './i18n';
import { clearRuns, loadRuns, runLimit, summarizeRuns, type Run } from './ai-run-stats';
import './styles/ai-skills.css';
import './styles/ai-run-stats.css';

export function openRunStats(): void {
  if (document.querySelector('dialog[open]')) return;
  const zh = getLanguage() === 'zh';
  const tr = (cn: string, en: string) => zh ? cn : en;
  const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  };
  const button = (text: string, click: () => void) => {
    const b = node('button', text);
    b.type = 'button';
    b.onclick = click;
    return b;
  };
  const title = tr('Agent 运行统计', 'Agent statistics');
  const dialog = node('dialog');
  dialog.className = 'ai-skills ai-run-stats';
  dialog.setAttribute('aria-label', title);
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.onclose = () => dialog.remove();
  const header = node('header');
  const close = button('×', () => dialog.close());
  close.setAttribute('aria-label', tr('关闭', 'Close'));
  header.append(node('strong', title), close);
  const nav = node('nav');
  const body = node('section');
  const footer = node('footer');
  const status = node('p');
  status.setAttribute('role', 'status');
  const error = () => { status.textContent = tr('无法读写本地统计。', 'Local statistics unavailable.'); };
  const labels = [tr('最近任务', 'Recent runs'), tr('工具', 'Tools'), tr('模型', 'Models')];
  const model = tr('模型', 'Model');
  const requests = tr('请求', 'Requests');
  const average = tr('平均耗时', 'Avg. time');
  const blocked = tr('重复拦截', 'Blocked repeats');
  const number = (n: number) => n.toLocaleString();
  const time = (ms: number) => ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s';
  const percent = (a: number, b: number) => b ? Math.round(a / b * 100) + '%' : '—';
  const tokens = (n: number, r: { reported: number; requests: number }) =>
    r.reported ? number(n) + (r.reported < r.requests ? '*' : '') : '—';
  const states = zh ? { complete: '已回复', limit: '达上限', cancelled: '取消', error: '出错' }
    : { complete: 'Replied', limit: 'Limit', cancelled: 'Cancelled', error: 'Error' };
  let runs: Run[] = [];
  let tab = 0;
  const table = (columns: string[], rows: string[][]) => {
    const grid = node('table');
    const head = grid.createTHead().insertRow();
    columns.forEach(c => head.append(node('th', c)));
    const tbody = grid.createTBody();
    for (const values of rows) {
      const row = tbody.insertRow();
      values.forEach(value => { row.insertCell().textContent = value; });
    }
    const scroll = node('div');
    scroll.append(grid);
    body.append(scroll);
  };
  function render() {
    body.replaceChildren();
    nav.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === tab)));
    const { models, tools } = summarizeRuns(runs);
    if (!runs.length || (tab === 1 && !tools.size)) {
      body.append(node('p', tr('暂无记录。任务结束后会在这里显示统计。', 'No data yet. Statistics appear after a run ends.')));
      return;
    }
    if (tab === 0) {
      table([tr('开始时间', 'Started'), model, tr('状态', 'Status'), tr('耗时', 'Time'), requests, '↑ Token', '↓ Token', blocked],
        runs.map(r => [new Date(r.at).toLocaleString(), r.model, states[r.finish], time(r.ms), number(r.requests),
          tokens(r.input, r), tokens(r.output, r), number(Object.values(r.tools).reduce((sum, t) => sum + t.blocked, 0))]));
    } else if (tab === 1) {
      table([tr('工具', 'Tool'), tr('执行', 'Calls'), tr('成功率', 'Success'), tr('失败', 'Failures'), average, blocked],
        [...tools].sort((a, b) => b[1].calls - a[1].calls).map(([name, t]) =>
          [name, number(t.calls), percent(t.success, t.calls), number(t.failed), t.calls ? time(t.ms / t.calls) : '—', number(t.blocked)]));
      body.append(node('p', tr('成功率按实际执行次数计算。超时计入失败。等待、取消、冲突或结果未知均未计为成功或失败。',
        'Success is measured across executions. Timeouts count as failures. Waiting, cancelled, conflicting and unknown results count as neither.')));
    } else {
      table([model, tr('任务', 'Runs'), tr('回复率', 'Reply rate'), average, requests, 'Token'],
        [...models].map(([name, m]) => [name, number(m.runs), percent(m.complete, m.runs),
          time(m.ms / m.runs), number(m.requests), tokens(m.tokens, m)]));
      body.append(node('p', tr('回复率表示正常结束并回复的任务占比，不评价答案正确性。', 'Reply rate measures normal completion, not answer quality.')));
    }
    if (tab !== 1) body.append(node('p', tr('↑ 输入　↓ 输出　* 仅部分请求上报用量　— 未上报',
      '↑ Input · ↓ Output · * Partial usage · — No usage reported')));
  }
  const clear = button(tr('清空统计', 'Clear statistics'), () => {
    footer.replaceChildren(node('span', tr('清空全部运行统计？', 'Clear all statistics?')),
      button(tr('取消', 'Cancel'), resetFooter), button(tr('确认清空', 'Confirm clear'), () => {
        try { clearRuns(); runs = []; status.textContent = ''; render(); resetFooter(); } catch { error(); }
      }));
  });
  function resetFooter() {
    footer.replaceChildren(node('span', tr('仅本机保存最近 ' + runLimit + ' 次任务', 'Last ' + runLimit + ' runs on this device')), clear);
  }
  labels.forEach((label, i) => nav.append(button(label, () => { tab = i; render(); })));
  try { runs = loadRuns(); } catch { error(); }
  render();
  resetFooter();
  dialog.append(header, nav, body, status, footer);
  document.body.append(dialog);
  dialog.showModal();
}
