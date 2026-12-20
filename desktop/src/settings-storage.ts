// One atomic Web Storage write per top-level field. The old record is a
// migration baseline only. An empty envelope explicitly resets a legacy value.
const PREFIX = 'meterm-settings-field-v1:';

export function readSettingsFields<T extends object>(base: T, keys: Iterable<string>): T {
  const result = { ...base } as Record<string, unknown>;
  for (const key of keys) {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) continue;
    try {
      const entry = JSON.parse(raw);
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      if ('value' in entry) result[key] = entry.value;
      else delete result[key];
    } catch { /* A damaged entry must not discard unrelated preferences. */ }
  }
  return result as T;
}

export function writeSettingsFields(sanitized: Record<string, unknown>): void {
  const entries = Object.entries(sanitized).map(([key, value]) =>
    [PREFIX + key, JSON.stringify({ value })] as const);
  for (const [key, value] of entries) localStorage.setItem(key, value);
}
