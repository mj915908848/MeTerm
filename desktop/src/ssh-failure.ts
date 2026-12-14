import type { Tab } from './tabs';
import type { SSHConnectionConfig } from './ssh';
import { sameConnection } from './connection-identity.ts';

export function failureReason(error: string, zh: boolean): string {
  if (/host.key.*(?:changed|mismatch)|密钥已变更|fingerprint mismatch/i.test(error))
    return zh ? '主机密钥发生变化。请先通过可信渠道核实指纹。' : 'Host key changed. Verify the fingerprint through a trusted channel first.';
  if (/proxy|socks|代理/i.test(error)) return zh ? '代理连接失败，请检查代理设置。' : 'Proxy connection failed. Check proxy settings.';
  if (/permission denied|auth|认证/i.test(error)) return zh ? '认证失败，请检查账号和凭据。' : 'Authentication failed. Check the account and credentials.';
  if (/timed? out|timeout|超时/i.test(error)) return zh ? '连接超时，请检查网络和端口。' : 'Connection timed out. Check the network and port.';
  if (/refused|拒绝连接/i.test(error)) return zh ? '连接被拒绝，请检查 SSH 服务和端口。' : 'Connection refused. Check the SSH service and port.';
  if (/resolve|dns|lookup|no such host|解析/i.test(error)) return zh ? '无法解析主机名，请检查地址。' : 'Hostname lookup failed. Check the address.';
  return zh ? '无法建立 SSH 连接。' : 'Could not establish the SSH connection.';
}

// Failed tabs retain plain endpoint metadata, never the submitted credentials.
export function failedTarget(c: SSHConnectionConfig): SSHConnectionConfig {
  const { name, host, port, username, authMethod, serverConnectionId, proxyType, proxyHost,
    proxyPort, proxyUsername, usesDesktopKeyLadder } = c;
  return { name, host, port, username, authMethod, serverConnectionId, proxyType, proxyHost,
    proxyPort, proxyUsername, usesDesktopKeyLadder };
}

export interface Failure {
  target: SSHConnectionConfig;
  reason: string;
  details: string;
}
export const connecting = new WeakMap<Tab, SSHConnectionConfig>();
export const failures = new WeakMap<Tab, Failure>();

export function retryConfig(failure: Failure, saved: SSHConnectionConfig[]) {
  return saved.find(c => sameConnection(c, failure.target));
}
