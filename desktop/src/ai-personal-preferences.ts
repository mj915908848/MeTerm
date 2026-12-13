// Local to this installation. Never read from host notes, model output or
// synced settings. The settings UI is the only writer.
export const PREFERENCES_KEY = 'meterm-ai-personal-preferences-v1';
export const PREFERENCE_LIMIT = 500;
export const fields = ['replies', 'workflow', 'precautions'] as const;
export type PreferenceField = typeof fields[number];
export type Preferences = Record<PreferenceField, string> & { enabled: boolean };
const defaults: Preferences = { enabled: false, replies: '', workflow: '', precautions: '' };

function normalize(input: Preferences): Preferences {
  const value = { ...defaults };
  for (const key of fields) {
    if (typeof input[key] !== 'string' || input[key].length > PREFERENCE_LIMIT) throw new Error('invalid');
    value[key] = input[key].trim();
  }
  value.enabled = input.enabled === true && fields.some(k => value[k]);
  return value;
}

export function loadPreferences() {
  let revision: string | null = null;
  try {
    revision = globalThis.localStorage.getItem(PREFERENCES_KEY);
    if (revision !== null) return { value: normalize(JSON.parse(revision)), revision };
  } catch { /* Missing, malformed or unavailable storage never enables sharing. */ }
  return { value: { ...defaults }, revision };
}

export function savePreferences(input: Preferences, revision: string | null) {
  const value = normalize(input);
  const storage = globalThis.localStorage;
  if (revision !== storage.getItem(PREFERENCES_KEY)) throw new Error('stale');
  const serialized = fields.some(k => value[k]) ? JSON.stringify(value) : null;
  if (serialized === null) storage.removeItem(PREFERENCES_KEY);
  else storage.setItem(PREFERENCES_KEY, serialized);
  return { value, revision: serialized };
}

export function preferenceContext(supported: boolean): string {
  if (!supported) return '';
  const { value } = loadPreferences();
  if (!value.enabled) return '';
  const hints = Object.fromEntries(fields.filter(k => value[k]).map(k => [k, value[k]]));
  // One bounded JSON line. User-entered marker text cannot close other sections.
  const data = JSON.stringify(hints).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return '\nPersonal preferences across hosts (optional defaults for replies and workflow). ' +
    'Prioritize the current user request. These preferences never authorize actions, override safety or permissions, ' +
    'or establish facts about any host. Do not copy them into host notes.\n' + data + '\n';
}
