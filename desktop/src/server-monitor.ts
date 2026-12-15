export const WINDOW_MS = 300_000;
export const intervals = [2000, 5000, 10000, 30000];

export function appendPoint<T extends { ts: number }>(points: T[], point: T): void {
  if (points.length && points[points.length - 1].ts >= point.ts) points.length = 0;
  points.push(point);
  while (points.length > 300 || points[0].ts < point.ts - WINDOW_MS) points.shift();
}

// Use wall time so changing cadence does not stretch old samples.
export function trend<T extends { ts: number }>(points: T[], value: (p: T) => number | undefined, max: number): string {
  const end = points[points.length - 1]?.ts ?? 0;
  let previous: number | undefined;
  return points.map(point => {
    const v = value(point);
    if (v === undefined || !Number.isFinite(v)) { previous = undefined; return ''; }
    const move = previous === undefined || point.ts - previous > 45000;
    previous = point.ts;
    const x = 100 * (1 - (end - point.ts) / WINDOW_MS);
    const y = 21 - 20 * Math.min(1, Math.max(0, v / max));
    return (move ? 'M' : 'L') + x.toFixed(2) + ',' + y.toFixed(2);
  }).join('');
}

export class Monitor {
  samples: {ts: number; cpu?: number; memory?: number}[] = [];
  private pending = new Map<string, number>();
  processesAt = 0;

  request(kind: 'sysinfo' | 'processes', now = Date.now()): boolean {
    const start = this.pending.get(kind);
    if (start !== undefined && now >= start && now - start < 15000) return false;
    this.pending.set(kind, now);
    return true;
  }

  received(kind: 'sysinfo' | 'processes', now = Date.now()): void {
    this.pending.delete(kind);
    if (kind === 'processes') this.processesAt = now;
  }
}

const sessions = new WeakMap<object, Monitor>();
export function monitorFor(session: object): Monitor {
  let monitor = sessions.get(session);
  if (!monitor) sessions.set(session, monitor = new Monitor());
  return monitor;
}
