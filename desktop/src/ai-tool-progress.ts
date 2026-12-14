import { toolOutcome, type ToolStatus } from './ai-tool-outcome.ts';

export type StepStatus = ToolStatus | 'running' | 'interrupted';
export type Step = { name: string; status: StepStatus; exitCode?: number; pane?: number };

export function stepResult(name: string, result: string | null, isError: boolean): Pick<Step, 'status' | 'exitCode'> {
  if (result === null) return { status: 'interrupted' };
  const outcome = toolOutcome(name, result);
  // A general error flag must not erase a more specific timeout or cancellation.
  if (isError && (outcome.status === 'success' || outcome.status === 'unknown')) return { status: 'failed' };
  return outcome;
}

const labels: Record<StepStatus, [string, string]> = {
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
  return step.exitCode ? label + (zh ? ' · 退出码 ' : ' · Exit ') + step.exitCode : label;
}

// Only summarize known calls. A tool batch does not predict how many steps
// the agent will request next. Never echo command arguments or raw output.
export function summarizeSteps(steps: Step[], zh: boolean) {
  if (!steps.length) throw new Error('Expected at least one tool step');
  const running = steps.filter(s => s.status === 'running');
  const issues = steps.filter(s => s.status !== 'running' && s.status !== 'success');
  const failed = issues.filter(s => s.status === 'failed' || s.status === 'timeout');
  const current = running[0] ?? failed[0] ?? issues[0] ?? steps[steps.length - 1];
  const count = steps.length;
  const parts: string[] = [];
  if (count > 1) {
    if (running.length) parts.push(zh ? `共 ${count} 步，${running.length} 步执行中` : `${running.length} of ${count} running`);
    else if (issues.length) parts.push(zh ? `${count} 步中 ${issues.length} 步需关注` : `${issues.length} of ${count} need attention`);
    else parts.push(zh ? `已完成 ${count} 步` : `Completed ${count} steps`);
  }
  if (count === 1 || (issues.length && !running.length)) parts.push(stepLabel(current, zh));
  if (running.length && issues.length) parts.push(zh ? `${issues.length} 步需关注` : `${issues.length} need attention`);
  if (current.pane) parts.push((zh ? '窗格 ' : 'Pane ') + current.pane);
  parts.push(current.name);
  const tone = failed.length ? 'error' : issues.length ? 'warning' : running.length ? 'running' : 'success';
  return { tone, text: parts.join(' · ') } as const;
}
