import type { SSHConnectionConfig } from './ssh';

// No credentials. A proxy can route identical private addresses to different hosts.
export function connectionIdentity(c: SSHConnectionConfig): string {
  return JSON.stringify([c.host.toLowerCase(), c.port || 22, c.username, c.authMethod, !!c.usesDesktopKeyLadder,
    c.proxyType || '', c.proxyHost?.toLowerCase() || '', c.proxyPort || 0, c.proxyUsername || '']);
}

export function sameConnection(a: SSHConnectionConfig, b: SSHConnectionConfig): boolean {
  if (a.multiplexSftp || b.multiplexSftp || connectionIdentity(a) !== connectionIdentity(b)) return false;
  return a.serverConnectionId && b.serverConnectionId
    ? a.serverConnectionId === b.serverConnectionId : !!a.name && a.name === b.name;
}
