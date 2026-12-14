import type { AIProvider } from './ai-provider';
import type { ToolStatus } from './ai-tool-outcome';

const key = 'meterm-agent-stats-v1';
export const runLimit = 100;
export type Finish = 'complete' | 'limit' | 'cancelled' | 'error';
export interface Counts {
  calls: number;
  success: number;
  failed: number;
  ms: number;
  blocked: number;
}
export interface Run {
  at: number;
  ms: number;
  model: string;
  finish: Finish;
  requests: number;
  reported: number;
  input: number;
  output: number;
  tools: Record<string, Counts>;
}

const counts = (): Counts => ({ calls: 0, success: 0, failed: 0, ms: 0, blocked: 0 });
const numeric = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const validTool = (name: string) => /^[a-z][a-z0-9_]{0,63}$/.test(name) && !Object.prototype.hasOwnProperty.call(Object.prototype, name);

function validRun(r: Run): boolean {
  return !!r && typeof r.model === 'string' && r.model.length <= 160 &&
    ['complete', 'limit', 'cancelled', 'error'].includes(r.finish) &&
    [r.at, r.ms, r.requests, r.reported, r.input, r.output].every(numeric) && r.reported <= r.requests &&
    !!r.tools && typeof r.tools === 'object' && !Array.isArray(r.tools) &&
    Object.entries(r.tools).every(([name, t]) => validTool(name) && !!t &&
      [t.calls, t.success, t.failed, t.ms, t.blocked].every(numeric) && t.success + t.failed <= t.calls);
}

export function loadRuns(): Run[] {
  const raw = localStorage.getItem(key);
  if (!raw) return [];
  const data = JSON.parse(raw);
  if (!Array.isArray(data)) throw new Error('Invalid statistics');
  return data.filter(validRun).slice(0, runLimit);
}

export function clearRuns(): void {
  localStorage.removeItem(key);
}

// One collector per user run, shared by retries, compaction and the final summary.
export class RunStats {
  private start = performance.now();
  private saved = false;
  private run: Run = {
    at: Date.now(), ms: 0, model: '', finish: 'error', requests: 0, reported: 0,
    input: 0, output: 0, tools: Object.create(null),
  };

  track(provider: AIProvider, model: string): AIProvider {
    const run = this.run;
    return {
      validateConfig: () => provider.validateConfig(),
      chat(messages, callbacks, signal, tools) {
        run.model = model.slice(0, 160);
        run.requests++;
        let settled = false;
        provider.chat(messages, {
          ...callbacks,
          onComplete(text, calls, reasoning, info) {
            const usage = info?.usage;
            if (!settled && usage && numeric(usage.input) && numeric(usage.output)) {
              run.reported++;
              run.input += usage.input;
              run.output += usage.output;
            }
            settled = true;
            callbacks.onComplete(text, calls, reasoning, info);
          },
        }, signal, tools);
      },
    };
  }

  tool(name: string, status: ToolStatus | 'blocked', ms: number): void {
    if (!validTool(name)) return;
    const t = this.run.tools[name] ??= counts();
    if (status === 'blocked') { t.blocked++; return; }
    t.calls++;
    t.ms += Math.max(0, Math.round(ms));
    if (status === 'success') t.success++;
    if (status === 'failed' || status === 'timeout') t.failed++;
  }

  save(finish: Finish): void {
    if (this.saved || !this.run.requests) return;
    this.saved = true;
    this.run.finish = finish;
    this.run.ms = Math.max(0, Math.round(performance.now() - this.start));
    try {
      localStorage.setItem(key, JSON.stringify([this.run, ...loadRuns().slice(0, runLimit - 1)]));
    } catch { /* A storage failure must never interrupt an Agent task. */ }
  }
}

export function summarizeRuns(runs: Run[]) {
  const tools = new Map<string, Counts>();
  const models = new Map<string, { runs: number; complete: number; requests: number; ms: number; tokens: number; reported: number }>();
  for (const r of runs) {
    const m = models.get(r.model) ?? { runs: 0, complete: 0, requests: 0, ms: 0, tokens: 0, reported: 0 };
    m.runs++;
    if (r.finish === 'complete') m.complete++;
    m.requests += r.requests;
    m.ms += r.ms;
    m.tokens += r.input + r.output;
    m.reported += r.reported;
    models.set(r.model, m);
    for (const [name, t] of Object.entries(r.tools)) {
      const total = tools.get(name) ?? counts();
      total.calls += t.calls;
      total.success += t.success;
      total.failed += t.failed;
      total.ms += t.ms;
      total.blocked += t.blocked;
      tools.set(name, total);
    }
  }
  return { models, tools };
}
