import type { SysInfoFields } from './drawer-system-info';
import type { Monitor } from './server-monitor';

function metric(n: unknown): string {
  return typeof n === 'number' && Number.isFinite(n) ? String(Math.round(n * 10) / 10) : '?';
}

export function freshSample(stamp: number, interval: number, now = Date.now()): boolean {
  return stamp > 0 && now >= stamp && now - stamp <= Math.max(15000, interval * 2);
}

// Allow-list numbers only. No hostnames, usernames, mount paths or command lines.
export function healthSnapshot(session: SysInfoFields, monitor: Monitor): string {
  const info = session.sysInfo;
  if (!info || !session.prevNetTimestamp) return '';
  const lines = [
    new Date(session.prevNetTimestamp).toISOString(),
    `CPU % ${metric(info.cpu_usage)} / cores ${metric(info.cpu_cores)}`,
    'Load 1/5/15 min ' + ((info.load_avg ?? []).slice(0, 3).map(metric).join(' ') || '?'),
    `RAM used/total bytes ${metric(info.mem_used)}/${metric(info.mem_total)}`,
    `Swap used/total bytes ${metric(info.swap_used)}/${metric(info.swap_total)}`,
  ];
  for (const [i, disk] of (info.disks ?? []).slice(0, 16).entries()) {
    lines.push(`Disk #${i + 1} used/total bytes ${metric(disk.used)}/${metric(disk.total)}`);
  }
  const samples = monitor.samples;
  if (samples.length > 1) {
    lines.push(`Window ${metric((session.prevNetTimestamp - samples[0].ts) / 1000)}s`);
    for (const key of ['cpu', 'memory'] as const) {
      const values = samples.map(p => p[key]).filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
      if (values.length) lines.push(`${key} % min/max ${metric(Math.min(...values))}/${metric(Math.max(...values))} (n=${values.length})`);
    }
  }
  const net = session.netHistory.get(session.selectedNic);
  const last = net?.[net.length - 1];
  if (last && last.ts === session.prevNetTimestamp) lines.push(`NIC RX/TX B/s ${metric(last.rxRate)}/${metric(last.txRate)}`);
  if (monitor.processesAt && Math.abs(session.prevNetTimestamp - monitor.processesAt) <= 60000 && session.processes?.length) {
    lines.push('Processes sampled ' + new Date(monitor.processesAt).toISOString() + ' (PID CPU% MEM%)');
    for (const p of session.processes.slice(0, 5)) lines.push([p.pid, p.cpu, p.mem].map(metric).join(' '));
  }
  return lines.join('\n');
}
