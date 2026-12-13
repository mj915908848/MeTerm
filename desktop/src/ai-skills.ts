// Local prompt templates only. No executable handlers or permission flags.
export interface Skill { name: string; body: string }
export const SKILLS_KEY = 'meterm-ai-skills-v1';
export const MAX_NAME = 48;
export const MAX_BODY = 6000;
export const MAX_VALUE = 512;
export const MAX_SKILLS = 40;
const slot = /\{\{\s*([\p{L}\p{N}_-]{1,32})\s*\}\}/gu;

export function parameters(body: string): string[] {
  const names = [...new Set(Array.from(body.matchAll(slot), match => match[1]))];
  if (names.length > 8) throw new Error('parameters');
  return names;
}

export function expandSkill(body: string, values: ReadonlyMap<string, string>): string {
  parameters(body);
  const text = body.replace(slot, (_, name) => {
    const value = values.get(name)?.trim();
    if (!value || value.length > MAX_VALUE) throw new Error('missing');
    return value;
  });
  if (!text.trim() || text.length > 16000) throw new Error('length');
  return text;
}

function validate(input: unknown): Skill[] {
  if (!Array.isArray(input) || input.length > MAX_SKILLS) throw new Error('limit');
  const used = new Set<string>();
  return input.map(item => {
    if (typeof item?.name !== 'string' || typeof item.body !== 'string') throw new Error('invalid');
    const name = item.name.trim();
    const body = item.body.trim();
    if (!name || !body || name.length > MAX_NAME || body.length > MAX_BODY || /[\r\n]/.test(name)) throw new Error('invalid');
    const key = name.normalize('NFKC').toLowerCase();
    if (used.has(key)) throw new Error('duplicate');
    used.add(key);
    parameters(body);
    return { name, body };
  });
}

export function loadSkills() {
  const revision = localStorage.getItem(SKILLS_KEY);
  return { items: revision === null ? [] : validate(JSON.parse(revision)), revision };
}

export function saveSkills(skills: Skill[], previous: string | null) {
  const items = validate(skills);
  const revision = items.length ? JSON.stringify(items) : null;
  if (localStorage.getItem(SKILLS_KEY) !== previous) throw new Error('stale');
  if (revision === null) localStorage.removeItem(SKILLS_KEY);
  else localStorage.setItem(SKILLS_KEY, revision);
  return { items, revision };
}

export function examples(zh: boolean): Skill[] {
  return zh ? [
    { name: '主机巡检', body: '只读检查当前主机的负载、内存、磁盘空间和异常服务。按紧急程度列出问题、依据和下一步建议。不要修改配置或重启服务。' },
    { name: '服务日志排查', body: '只读排查 {{服务名}} 在过去 {{分钟数}} 分钟内的错误日志。隐藏敏感信息，整理时间线，列出可能原因和验证方法。' },
    { name: '部署前检查', body: '检查 {{项目目录}} 的部署准备情况，包括版本、未提交变更、配置和磁盘空间。只读检查，给出部署和回滚计划，等待确认。' },
  ] : [
    { name: 'Host health check', body: 'Inspect load, memory, disk space and failed services on this host. Rank issues by urgency with evidence and next steps. Read only. Do not change settings or restart services.' },
    { name: 'Service logs', body: 'Review error logs for {{service}} from the past {{minutes}} minutes. Redact secrets, summarize the timeline and suggest causes and verification steps. Read only.' },
    { name: 'Deployment review', body: 'Check {{directory}} for deployment readiness, including version, uncommitted changes, configuration and disk space. Use read-only checks and propose a deployment and rollback plan. Wait for approval.' },
  ];
}
