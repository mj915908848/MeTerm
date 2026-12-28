import { toolOutcome, type ToolStatus } from './ai-tool-outcome.ts';

export type StepStatus = ToolStatus | 'running' | 'interrupted';
export type Step = { name: string; status: StepStatus; exitCode?: number; priorUnconfirmed?: boolean; pane?: number };

export function stepResult(name: string, result: string | null, isError: boolean, command?: unknown): Pick<Step, 'status' | 'exitCode' | 'priorUnconfirmed'> {
  if (result === null) return { status: 'interrupted' };
  const outcome = toolOutcome(name, result, command);
  // A general error flag must not erase a more specific timeout or cancellation.
  if (isError && (outcome.status === 'success' || outcome.status === 'unknown')) return { status: 'failed' };
  return outcome;
}

const labels: Record<StepStatus, [string, string]> = {
  no_match: ['已完成', 'Completed'],
  running: ['执行中', 'Running'],
  success: ['已完成', 'Completed'],
  failed: ['失败', 'Failed'],
  timeout: ['超时', 'Timed out'],
  cancelled: ['已取消', 'Cancelled'],
  waiting: ['等待输入', 'Waiting for input'],
  unknown: ['结果未确认', 'Outcome unconfirmed'],
  conflict: ['文件冲突', 'File conflict'],
  interrupted: ['已中断', 'Interrupted'],
};

export function stepLabel(step: Step, zh: boolean): string {
  const label = labels[step.status][zh ? 0 : 1];
  const text = step.exitCode ? label + (zh ? ' · 退出码 ' : ' · Exit ') + step.exitCode : label;
  if (step.status !== 'no_match') return text;
  if (step.priorUnconfirmed) return zh
    ? `末尾查询无匹配 · 退出码 ${step.exitCode} · 前序状态未确认`
    : `Final query found no matches · Exit ${step.exitCode} · Earlier commands unverified`;
  return text + (zh ? ' · 无匹配' : ' · No matches');
}

// Only summarize known calls. A tool batch does not predict how many steps
// the agent will request next. Never echo command arguments or raw output.
export function summarizeSteps(steps: Step[], zh: boolean) {
  if (!steps.length) throw new Error('Expected at least one tool step');
  const running = steps.filter(s => s.status === 'running');
  const miss = steps.find(s => s.status === 'no_match');
  const issues = steps.filter(s => s.status !== 'running' && s.status !== 'success' && s.status !== 'no_match');
  const failed = issues.filter(s => s.status === 'failed' || s.status === 'timeout');
  const current = running[0] ?? failed[0] ?? issues[0] ?? miss ?? steps[steps.length - 1];
  const count = steps.length;
  const parts: string[] = [];
  if (count > 1) {
    if (running.length) parts.push(zh ? `共 ${count} 步，${running.length} 步执行中` : `${running.length} of ${count} running`);
    else if (issues.length) parts.push(zh ? `${count} 步中 ${issues.length} 步需关注` : `${issues.length} of ${count} need attention`);
    else if (miss) parts.push(zh ? `共 ${count} 步` : `${count} steps`);
    else parts.push(zh ? `已完成 ${count} 步` : `Completed ${count} steps`);
  }
  if (current.status === 'no_match' || count === 1 || (issues.length && !running.length)) parts.push(stepLabel(current, zh));
  if (running.length && issues.length) parts.push(zh ? `${issues.length} 步需关注` : `${issues.length} need attention`);
  if (current.pane) parts.push((zh ? '窗格 ' : 'Pane ') + current.pane);
  parts.push(current.name);
  const tone = failed.length ? 'error' : issues.length ? 'warning' : running.length ? 'running' : miss ? 'neutral' : 'success';
  return { tone, text: parts.join(' · ') } as const;
}
