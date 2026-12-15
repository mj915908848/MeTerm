// Plain text stays authoritative for old clients. Load metadata only when
// its text still matches. One line = one fact, scoped by the caller's host.
export const categories = ['general', 'service', 'path', 'caution', 'experience'] as const;
export type Category = typeof categories[number];
export type Origin = 'legacy' | 'user' | 'agent';
export interface Fact {
  text: string;
  category: Category;
  origin: Origin;
  pinned: boolean;
  paused?: boolean;
  updatedAt: number;
}

function identity(text: string): string {
  // Preserve case, internal spaces and leading flags in paths/commands.
  return text.trim().replace(/^[-*•]\s+/, '');
}

export function factsFromText(notes: string, updatedAt: number, metadata?: unknown): Fact[] {
  const known = new Map<string, Fact>();
  if (Array.isArray(metadata)) {
    for (const item of metadata) {
      if (item && typeof item.text === 'string' && categories.includes(item.category)
          && ['legacy', 'user', 'agent'].includes(item.origin) && typeof item.pinned === 'boolean'
          && Number.isFinite(item.updatedAt)) {
        const { text, category, origin, pinned, updatedAt } = item;
        known.set(text, { text, category, origin, pinned, updatedAt, ...(item.paused === true ? { paused: true } : {}) });
      }
    }
  }
  const seen = new Set<string>();
  const facts: Fact[] = [];
  for (const line of notes.split('\n')) {
    const text = line.trim();
    if (!text || seen.has(identity(text))) continue;
    seen.add(identity(text));
    facts.push(known.get(text) ?? { text, category: 'general', pinned: false, origin: 'legacy', updatedAt });
  }
  return facts;
}

export type Change =
  | { kind: 'add'; text: string; category: Category }
  | { kind: 'edit'; index: number; text: string; category: Category }
  | { kind: 'pin' | 'pause' | 'delete'; index: number }
  | { kind: 'append' | 'replace' | 'experience'; text: string };

export function changeFacts(current: Fact[], change: Change, now: number): Fact[] {
  const next = current.slice();
  if ('index' in change && !current[change.index]) throw new Error('stale');
  switch (change.kind) {
    case 'pause':
      next[change.index] = { ...current[change.index], paused: !current[change.index].paused, updatedAt: now };
      break;
    case 'pin':
      next[change.index] = { ...current[change.index], pinned: !current[change.index].pinned, updatedAt: now };
      break;
    case 'delete':
      next.splice(change.index, 1);
      break;
    case 'edit': {
      const text = change.text.trim();
      if (!text || /[\r\n]/.test(text)) throw new Error('single');
      if (current.some((f, i) => i !== change.index && identity(f.text) === identity(text))) throw new Error('duplicate');
      const old = current[change.index];
      next[change.index] = { ...old, text, category: change.category, updatedAt: now,
        origin: old.text === text ? old.origin : 'user' };
      break;
    }
    case 'add':
    case 'experience':
    case 'append':
    case 'replace': {
      const existing = new Map(current.map(f => [identity(f.text), f]));
      // An Agent rewrite can condense ordinary entries but cannot discard pinned or paused facts.
      if (change.kind === 'replace') next.splice(0, next.length, ...current.filter(f => f.pinned || f.paused));
      const seen = new Set(next.map(f => identity(f.text)));
      for (const fact of factsFromText(change.text, now)) {
        const id = identity(fact.text);
        if (seen.has(id)) continue;
        seen.add(id);
        next.push(existing.get(id) ?? { ...fact, origin: change.kind === 'add' ? 'user' : 'agent',
          category: change.kind === 'add' ? change.category : change.kind === 'experience' ? 'experience' : 'general' });
      }
      if ((change.kind === 'add' || change.kind === 'experience') && next.length === current.length) throw new Error('duplicate');
      break;
    }
  }
  return next.sort((a, b) => Number(b.pinned) - Number(a.pinned));
}
