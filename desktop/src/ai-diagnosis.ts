import type { CommandResult } from './command-tracker';
import type { ManagedTerminal } from './terminal-types';
import { lastCommandBlock } from './terminal-command-block.ts';

// A visible tag survives retry, history restore and resume. It can only
// narrow permissions. Only the explicit diagnosis action adds it.
export const DIAGNOSIS = '[MeTerm Diagnosis]';
export const DIAGNOSIS_LIMIT = 4800;

export function diagnosisToolAllowed(name: string, historyEnabled: boolean): boolean {
  return historyEnabled && name === 'search_history';
}

// Best effort only. Always show the exact text for manual review.
export function redactEvidence(raw: string): string {
  return raw.replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\n]*PRIVATE KEY-----|$)/gi, '[private key removed]')
    .replace(/(\b[a-z][\w+.-]*:\/\/)[^\s/@]+@/gi, '$1[redacted]@')
    .replace(/^(.*?\b(?:authorization|cookie|set-cookie)\s*:).*$/gim, '$1 [redacted]')
    .replace(/((?:\b|--)(?:[\w-]{0,48}[_-])?(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret)["']?\s*(?:[:=]\s*|\s+))(?:"[^"\n]*"|'[^'\n]*'|[^\s&;,]+)/gi, '$1[redacted]')
    .replace(/\b(?:gh[pousr]_|github_pat_|sk-)[\w-]{12,}/g, '[redacted]')
    .trim();
}

export function failureDraft(
  result: CommandResult | undefined,
  block: ReturnType<typeof lastCommandBlock>,
  zh: boolean,
): string {
  if (!result || !Number.isInteger(result.exitCode) || !result.exitCode || !result.command.trim()) return '';
  const command = redactEvidence(result.command).slice(0, 700);
  const header = zh ? `退出码 ${result.exitCode}\n命令 ${command}` : `Exit code ${result.exitCode}\nCommand ${command}`;
  if (!block || block.byAgent || block.command !== result.command || block.exitCode !== result.exitCode) return header;
  const output = redactEvidence(block.output);
  const tail = output.length > 3800 ? '…\n' + output.slice(-3800) : output;
  return tail ? header + '\n\n' + tail : header;
}

export function terminalFailure(mt: ManagedTerminal | undefined, zh: boolean): string {
  if (!mt?.shellState.hookInjected || mt.shellState.phase !== 'ready'
    || !mt.commandTracker?.latest || mt.commandTracker.running) return '';
  return failureDraft(mt.commandTracker.latest, lastCommandBlock(mt), zh);
}

export function diagnosisRequest(evidence: string, zh: boolean, health = false): string {
  const body = redactEvidence(evidence);
  if (!body || evidence.length > DIAGNOSIS_LIMIT) throw new Error('invalid');
  const task = health ? (zh
    ? '结合当前主机备忘和经验，评估这份服务器快照。先概括健康状况，再按影响列出异常、证据和验证建议。区分瞬时峰值和持续压力，说明采样局限，缺失值用 ? 表示。没有明确异常时直接说明。仅分析，不执行操作。'
    : 'Assess this server snapshot using relevant host notes and lessons. Summarize health, then rank issues by impact with evidence and verification advice. Distinguish spikes from sustained pressure, explain sampling limits and treat ? as unknown. Say if no issue is evident. Analysis only.')
    : zh
    ? '请诊断以下故障。列出关键证据、最可能原因、验证方法和修复建议。参考本机或当前主机的备忘和经验，必要时经我确认后检索同主机历史。仅分析，不执行操作。'
    : 'Diagnose this failure. Explain the evidence, likely cause, verification steps and possible fixes. Consult relevant host notes and lessons. If needed, request approval to search this host’s history. Analysis only.';
  return DIAGNOSIS + '\n' + task + '\n\n' + body;
}
