import type { ToolDefinition } from './ai-tools-core';

const paths = new Set(['path', 'local_path', 'remote_path', 'cwd']);
const counts = new Set(['lines', 'pane', 'offset', 'limit', 'max_entries', 'max_results', 'max_hits']);

// Validate the runtime payload, not just the schema advertised to the model.
// Do not copy argument values (which can include credentials) into errors.
export function validateToolArguments(def: ToolDefinition, args: Record<string, unknown>): string | undefined {
  const { required, properties } = def.parameters;
  const owns = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  for (const key of required) {
    if (!owns(args, key)) return 'Missing required argument: ' + key;
  }
  for (const [key, value] of Object.entries(args)) {
    if (!owns(properties, key)) return 'Unexpected argument. Use only fields in the tool schema.';
    const spec = properties[key];
    if (spec.type === 'array' ? !Array.isArray(value) : typeof value !== spec.type) {
      return key + ' must be of type ' + spec.type;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || (counts.has(key) && (!Number.isSafeInteger(value) || value < 1))
        || (spec.minimum != null && value < spec.minimum) || (spec.maximum != null && value > spec.maximum)
        || (key === 'timeout' && (value <= 0 || value > 1800)) || (key === 'idle_timeout' && value <= 0)) {
        return 'Invalid numeric range for ' + key;
      }
    }
    if (typeof value === 'string') {
      if (paths.has(key) && (!value.trim() || value.includes('\0'))) return 'Invalid path in ' + key;
      if ((key === 'command' && (!value.trim() || value.includes('\0')))
        || (key === 'old_string' && !value.length)) return 'Invalid value for ' + key;
    }
  }
}
