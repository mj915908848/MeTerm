import { readFileSync } from 'node:fs';

// Run the production controls in the same isolated DOM as the view under test.
// Some harnesses compile only a function body, without its module imports.
const controls = readFileSync(new URL('../src/ui-controls.ts', import.meta.url), 'utf8')
  .replace(/^export function /gm, 'function ');

export function withControls(source: string): string {
  return controls + '\n' + source.replace(/^import { (.+) } from '\.\/ui-controls';$/m,
    (_, names) => names.includes('actionButton as button') ? 'const button = actionButton;' : '');
}
