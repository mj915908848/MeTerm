import type { SplitNode } from './split-pane';
import type { Tab } from './tabs';

// Only use explicitly selected fields. Never persist live config objects, shell
// commands, terminal titles, scrollback, broadcast state, or runtime IDs.
export type Target =
  | { kind: 'local'; cwd: string }
  | { kind: 'ssh'; name: string; host: string; port: number; username: string; cwd: string }
  | { kind: 'jump'; name: string; host: string; username: string; assetId: string; address: string; accountId: string; account: string };

export type Layout =
  | { type: 'leaf'; focused: boolean; target: Target }
  | { type: 'branch'; direction: 'horizontal' | 'vertical'; ratio: number; children: [Layout, Layout] };

export interface Workspace {
  version: 1;
  name: string;
  active: number;
  tabs: Layout[];
}

export function captureLayout(node: SplitNode, focus: string, target: (id: string) => Target): Layout {
  if (node.type === 'leaf') return { type: 'leaf', focused: node.id === focus, target: target(node.sessionId) };
  return {
    type: 'branch', direction: node.direction, ratio: node.ratio,
    children: [captureLayout(node.children[0], focus, target), captureLayout(node.children[1], focus, target)],
  };
}

function validText(s: unknown, max = 512): s is string {
  return typeof s === 'string' && s.length <= max && !/[\x00-\x1f\x7f]/.test(s);
}

export function validDirectory(cwd: string): boolean {
  return validText(cwd, 4096) && (cwd.startsWith('/') || /^[a-z]:[\\/]/i.test(cwd));
}

export function directoryCommand(path: string, shell: string | null): string | null {
  if (!validDirectory(path) || !path.startsWith('/') || (shell !== 'bash' && shell !== 'zsh')) return null;
  return " builtin cd -- '" + path.replaceAll("'", "'\\''") + "'";
}

function validTarget(t: Target): boolean {
  if (!t || typeof t !== 'object') return false;
  if (t.kind === 'local') return t.cwd === '' || validDirectory(t.cwd);
  if (![t.name, t.host, t.username].every(v => validText(v)) || !t.name || !t.host) return false;
  if (t.kind === 'ssh') return Number.isInteger(t.port) && t.port > 0 && t.port <= 65535
    && (t.cwd === '' || validDirectory(t.cwd));
  return t.kind === 'jump' && [t.assetId, t.address, t.accountId, t.account].every(v => validText(v) && !!v);
}

export function decodeWorkspace(raw: string): Workspace | null {
  try {
    if (raw.length > 512_000) return null;
    const w = JSON.parse(raw) as Workspace;
    if (w.version !== 1 || !validText(w.name, 64) || !w.name.trim() || !Array.isArray(w.tabs)
      || !w.tabs.length || w.tabs.length > 64 || !Number.isInteger(w.active) || w.active < 0 || w.active >= w.tabs.length) return null;
    let leaves = 0;
    for (const root of w.tabs) {
      let focused = 0;
      function check(node: Layout, depth: number): boolean {
        if (!node || depth > 32) return false;
        if (node.type === 'leaf') {
          if (node.focused) focused++;
          return ++leaves <= 64 && typeof node.focused === 'boolean' && validTarget(node.target);
        }
        return node.type === 'branch' && (node.direction === 'horizontal' || node.direction === 'vertical')
          && Number.isFinite(node.ratio) && node.ratio >= 0.15 && node.ratio <= 0.85
          && Array.isArray(node.children) && node.children.length === 2
          && node.children.every(child => check(child, depth + 1));
      }
      if (!check(root, 0) || focused !== 1) return null;
    }
    return asTabs(w);
  } catch { return null; }
}

export function targets(node: Layout): Target[] {
  return node.type === 'leaf' ? [node.target] : node.children.flatMap(targets);
}

// Build each tab off-screen. Incomplete tabs must never replace live panes.
export async function prepareTab(
  layout: Layout, newId: () => string, connect: (target: Target) => Promise<string>,
  mount: (tab: Tab) => void, release: (id: string) => void,
): Promise<Tab> {
  const paneNumbers = new Map<string, number>();
  const opened: string[] = [];
  let focusedPaneId = '';
  async function build(node: Layout): Promise<SplitNode> {
    const id = newId();
    if (node.type === 'branch') return {
      type: 'branch', id, direction: node.direction, ratio: node.ratio,
      children: [await build(node.children[0]), await build(node.children[1])],
    };
    if (node.focused) focusedPaneId = id;
    paneNumbers.set(id, paneNumbers.size + 1);
    const sessionId = await connect(node.target);
    opened.push(sessionId);
    return { type: 'leaf', id, sessionId };
  }
  try {
    const splitRoot = await build(layout);
    const tab: Tab = {
      id: 'tab-workspace-' + newId(), splitRoot, focusedPaneId,
      paneNumbers, paneCounterNext: paneNumbers.size + 1, title: '', status: 'connecting',
    };
    mount(tab);
    return tab;
  } catch (error) {
    for (const id of opened) release(id);
    throw error;
  }
}

export type WorkspaceHost = Pick<Extract<Target, { kind: 'ssh' }>, 'name' | 'host' | 'port' | 'username'>;

/** Read legacy trees without rewriting storage or losing the selected host. */
export function asTabs(workspace: Workspace): Workspace {
  if (workspace.tabs.every(tab => tab.type === 'leaf')) return workspace;
  const tabs: Layout[] = [];
  let active = 0;
  function visit(node: Layout, index: number) {
    if (node.type === 'branch') {
      for (const child of node.children) visit(child, index);
      return;
    }
    if (index === workspace.active && node.focused) active = tabs.length;
    tabs.push({ ...node, focused: true });
  }
  workspace.tabs.forEach(visit);
  return { ...workspace, tabs, active };
}

export function workspaceFromHosts(name: string, hosts: readonly WorkspaceHost[]): Workspace | null {
  if (!hosts.length || hosts.length > 64) return null;
  const tabs = hosts.map(({ name, host, port, username }): Layout => ({
    type: 'leaf', focused: true, target: { kind: 'ssh', name, host, port, username, cwd: '' },
  }));
  return decodeWorkspace(JSON.stringify({ version: 1, name: name.trim(), active: 0, tabs }));
}
