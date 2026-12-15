import type { ProcessInfo } from './protocol';

export type SortKey = 'cpu' | 'mem' | 'command';

export function filterProcesses(rows: ProcessInfo[], query: string, key: SortKey | undefined, descending: boolean): ProcessInfo[] {
  const needle = query.trim().toLowerCase();
  const filtered = rows.filter(p => [p.pid, p.user, p.command].some(value => String(value).toLowerCase().includes(needle)));
  if (!key) return filtered;
  return filtered.sort((a, b) => {
    const x = a[key], y = b[key];
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    return (descending ? -order : order) || a.pid - b.pid;
  });
}
