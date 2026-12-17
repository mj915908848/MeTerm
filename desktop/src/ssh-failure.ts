import type { Tab } from './tabs';
import type { SSHConnectionConfig } from './ssh';
import { sameConnection } from './connection-identity.ts';

export function failureReason(error: string, zh: boolean): string {
  if (/ssh_network_(unreachable|denied)|no route to host|network is unreachable|tcp connect .*?(permission denied|operation not permitted)/i.test(error)) {
    const denied = /denied|not permitted/i.test(error);
    const reason = denied ? (zh ? '网络访问被拒绝。' : 'Network access denied. ') : (zh ? '无法到达主机。' : 'Host unreachable. ');
    const mac = typeof navigator !== 'undefined' && /Macintosh|Mac OS/i.test(navigator.userAgent);
    return reason + (mac
      ? (zh ? '检查网络和 VPN。连接局域网设备时，请在「系统设置 → 隐私与安全性 → 本地网络」核对 MeTerm 权限。' : 'Check your network and VPN. For LAN devices, check MeTerm in System Settings → Privacy & Security → Local Network.')
      : (zh ? '请检查网络、VPN 和防火墙设置。' : 'Check the network, VPN and firewall.'));
  }
  if (/ssh_handshake_failed|SSH connect:/i.test(error)) return zh ? 'SSH 握手失败，请确认端口运行的是 SSH 服务。' : 'Handshake failed. Verify the port runs SSH.';
  if (/ssh_channel_failed/i.test(error)) return zh ? '登录后无法打开终端，请检查服务器的会话限制和 Shell 设置。' : 'Cannot open a terminal. Check session limits and shell settings.';
  if (/ssh_tcp_failed/i.test(error)) return zh ? 'TCP 连接失败，请检查主机地址和端口。' : 'TCP connection failed. Check the address and port.';
  if (/credential_(load_failed|unavailable|load_timeout)/i.test(error)) return zh ? '无法读取保存的凭据，请检查钥匙串或重新填写。' : 'Cannot read saved credentials. Check the credential store or enter them again.';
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
