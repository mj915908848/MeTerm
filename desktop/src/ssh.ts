import { icon as uiIcon } from './icons';
import { invoke } from '@tauri-apps/api/core';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import { homeDir, join as joinPath } from '@tauri-apps/api/path';
import { t, getLanguage } from './i18n';
import { failureMessage } from './ssh-failure';
import { supportsConnectionWorkflow } from './app-state';
import { escapeHtml } from './status-bar';
import { loadGroupOrder, sshKey, setConnectionGroup, removeConnectionGroup, getConnectionGroup } from './connection-groups';
import {
  connectionIdsForConfigs,
  existingConnectionId,
  markSshCredentialMigrationManualRequired,
  syncUpsert,
  syncDelete,
} from './connection-sync';

interface SshAgentStatus { available: boolean; key_count: number; reason: string; }

/**
 * Probe ssh-agent and ~/.ssh for default identity. Updates the key input's
 * placeholder ("leave empty to auto-use ~/.ssh/id_ed25519") and toggles the
 * agent badge ("agent: 3"). Called lazily the first time the user enters
 * key auth mode so the dialog open path stays snappy.
 */
async function refreshKeyHints(keyInput: HTMLInputElement, badge: HTMLElement): Promise<void> {
  try {
    const [agent, defaultKey] = await Promise.all([
      invoke<SshAgentStatus>('check_ssh_agent').catch(() => null),
      invoke<string | null>('detect_default_ssh_key').catch(() => null),
    ]);

    // Placeholder: "留空自动 (~/.ssh/id_ed25519)" / "Leave empty: auto (~/.ssh/id_ed25519)"
    if (defaultKey) {
      keyInput.placeholder = t('sshKeyPlaceholderAuto').replace('{path}', defaultKey);
    } else if (agent?.available && agent.key_count > 0) {
      keyInput.placeholder = t('sshKeyPlaceholderAgent');
    } else {
      keyInput.placeholder = t('sshKeyPlaceholderDefault');
    }

    // Badge: show only when agent is reachable with at least one key.
    if (agent?.available && agent.key_count > 0) {
      badge.textContent = t('sshAgentBadge').replace('{count}', String(agent.key_count));
      badge.title = t('sshAgentBadgeHint');
      badge.dataset.ready = '1';
      badge.style.display = keyInput.style.display === 'none' ? 'none' : '';
    } else {
      badge.dataset.ready = '0';
      badge.style.display = 'none';
    }
  } catch {
    console.warn('[ssh] refreshKeyHints failed');
  }
}
export interface SSHConnectionConfig {
  /** Stable native registry identity; metadata only, never a credential. */
  serverConnectionId?: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: 'password' | 'key';
  /**
   * When this connection was first saved (ms since epoch), for "sort by date
   * added". Kept across edits; entries saved by older builds have none.
   */
  addedAt?: number;
  /** Explicit owner choice to use desktop ssh-agent/default identities. */
  usesDesktopKeyLadder?: boolean;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  skipShellHook?: boolean;
  /** Run SFTP on a sub-channel of the existing terminal session instead
   *  of opening a separate authenticated SSH connection. */
  multiplexSftp?: boolean;
  proxyType?: string;      // 'socks5' | 'http' | '' (direct)
  proxyHost?: string;
  proxyPort?: number;
  proxyUsername?: string;
  proxyPassword?: string;
}

type SSHSessionCreateResponse = {
  id: string;
  created_at: string;
  state: string;
  executor_type: string;
  /** Which auth path succeeded — see Rust `SshAuthUsed`. */
  auth_method_used?: 'password' | 'key_explicit' | 'agent' | 'key_default';
};

/** Most recent auth method that succeeded — read by the home page after
 *  createSSHSession resolves so it can flash a one-line toast like
 *  "已通过 ssh-agent 连接". Reset by addRecentConnection. */
let lastAuthMethodUsed: SSHSessionCreateResponse['auth_method_used'] = undefined;
export function consumeLastAuthMethodUsed(): SSHSessionCreateResponse['auth_method_used'] {
  const v = lastAuthMethodUsed;
  lastAuthMethodUsed = undefined;
  return v;
}

// Host key verification error from backend (409 Conflict)
interface HostKeyError {
  error: 'host_key_unknown' | 'host_key_mismatch';
  hostname: string;
  fingerprint: string;
  key_type: string;
  message: string;
}

const SSH_CONNECTIONS_KEY = 'meterm-ssh-connections';

/** True only for inline private-key material; every other value is treated as a path. */
export function isInlinePrivateKey(privateKey?: string): boolean {
  if (!privateKey) return false;
  const trimmed = privateKey.trimStart();
  return privateKey.includes('\n')
    || trimmed.startsWith('-----BEGIN ')
    || trimmed.startsWith('---- BEGIN SSH2 ')
    || trimmed.startsWith('PuTTY-User-Key-File-');
}

/**
 * Drop fields that describe a *live session* rather than the connection.
 *
 * `skipShellHook` is derived, not chosen: `handleSSHConnect()` fills it
 * from the global "SSH/远程会话自动注入 Shell Hook" setting. It used to be
 * persisted with the saved record, which made it win over the setting
 * forever — the connection form only ever prefilled from the record and
 * has no control for it, so an entry saved while the toggle was off
 * could never get the hook again. Stripping it on write (and again on
 * read, for records already on disk) hands authority back to the
 * setting.
 */
function stripRuntimeOnlyFields(config: SSHConnectionConfig): SSHConnectionConfig {
  const stripped = { ...config };
  delete stripped.skipShellHook;
  return stripped;
}

function stripSecrets(config: SSHConnectionConfig): SSHConnectionConfig {
  const {
    password: _password,
    passphrase: _passphrase,
    proxyPassword: _proxyPassword,
    ...metadata
  } = config;
  if (isInlinePrivateKey(metadata.privateKey)) delete metadata.privateKey;
  return stripRuntimeOnlyFields(metadata as SSHConnectionConfig);
}

function hasLegacyPlaintext(config: SSHConnectionConfig): boolean {
  return Boolean(
    config.password
    || config.passphrase
    || config.proxyPassword
    || isInlinePrivateKey(config.privateKey),
  );
}

function storageListHasLegacyPlaintext(storageKey: string): boolean {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return false;
  try {
    const connections: unknown = JSON.parse(raw);
    // A malformed legacy source may still contain the only credential copy.
    // Keep it pending for an explicit recovery flow instead of silently
    // declaring migration complete.
    if (!Array.isArray(connections)) return true;
    return connections.some((value) => (
      typeof value !== 'object'
      || value === null
      || hasLegacyPlaintext(value as SSHConnectionConfig)
    ));
  } catch {
    return true;
  }
}

/** Startup-safe local inspection; no native command or Keychain API is used. */
export function hasLegacySshPlaintextMigration(): boolean {
  return storageListHasLegacyPlaintext(SSH_CONNECTIONS_KEY)
    || storageListHasLegacyPlaintext(SSH_RECENT_KEY);
}

/**
 * One-time migration of legacy Web Storage plaintext. Saved connection
 * credentials are sent directly to the id-bound Rust vault; they are never
 * read back into JavaScript. Recent history is metadata-only and does not
 * retain standalone credentials.
 */
export async function migrateSSHCredentials(): Promise<void> {
  const migrateStorageList = async (storageKey: string, persistSaved: boolean): Promise<void> => {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return;
    try {
      const connections = JSON.parse(raw) as SSHConnectionConfig[];
      if (!Array.isArray(connections)) throw new Error('invalid SSH connection storage');
      for (let index = 0; index < connections.length; index += 1) {
        const connection = connections[index];
        if (typeof connection?.name !== 'string' || !connection.name) {
          throw new Error('cannot migrate unnamed SSH connection');
        }
        if (!hasLegacyPlaintext(connection)) continue;
        if (persistSaved) {
          // Commit one native vault transaction first, then immediately scrub
          // only that successful source. Later failures retain their exact
          // plaintext source and never cause an automatic startup retry.
          await syncUpsert(connection);
          connections[index] = stripSecrets(connection);
          localStorage.setItem(storageKey, JSON.stringify(connections));
        }
      }
      if (!persistSaved) {
        localStorage.setItem(storageKey, JSON.stringify(connections.map(stripSecrets)));
      }
    } catch (error) {
      markSshCredentialMigrationManualRequired('legacy_plaintext', 'previous_failure');
      throw error;
    }
  };
  await migrateStorageList(SSH_CONNECTIONS_KEY, true);
  await migrateStorageList(SSH_RECENT_KEY, false);
}

// ─── Connection storage (metadata in localStorage, secrets in Rust vault) ───

export function loadSavedConnections(): SSHConnectionConfig[] {
  try {
    const raw = localStorage.getItem(SSH_CONNECTIONS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      // Normalize on read so records written by older builds (which did
      // persist `skipShellHook`) stop overriding the settings toggle
      // without needing a one-time migration pass. Any later write
      // persists the cleaned shape (see stripRuntimeOnlyFields).
      return (parsed as SSHConnectionConfig[]).map(stripRuntimeOnlyFields);
    }
  } catch {}
  return [];
}

export async function saveConnections(connections: SSHConnectionConfig[]): Promise<void> {
  localStorage.setItem(SSH_CONNECTIONS_KEY, JSON.stringify(connections.map(stripSecrets)));
}

export async function addConnection(config: SSHConnectionConfig, createOnly = false): Promise<void> {
  // The native registry/vault is authoritative. Do not publish metadata that
  // looks saved until its credential transaction has completed.
  await syncUpsert(config, createOnly);
  try {
    publishSSHProfile(config);
  } catch {
    throw new Error('SSH profile write failed');
  }
}

function publishSSHProfile(config: SSHConnectionConfig): void {
  const registryId = existingConnectionId(config.name);
  const connections = loadSavedConnections();
  const existing = connections.findIndex((c) => (
    c.name === config.name
    || Boolean(registryId && c.serverConnectionId === registryId)
  ));
  const stripped = stripSecrets({
    ...config,
    serverConnectionId: registryId,
    addedAt: existing >= 0 ? connections[existing].addedAt : Date.now(),
  });
  if (existing >= 0) {
    connections[existing] = stripped;
  } else {
    connections.push(stripped);
  }
  localStorage.setItem(SSH_CONNECTIONS_KEY, JSON.stringify(connections));
}

export async function removeConnection(name: string): Promise<void> {
  try {
    await syncDelete(name);
  } catch {
    // The server-side soft delete is best effort: its own contract says a
    // failure only warns, so it must not abort the local removal below.
    console.warn('[ssh] removeConnection: sync delete failed, removing locally anyway');
  }
  const connections = loadSavedConnections().filter((c) => c.name !== name);
  localStorage.setItem(SSH_CONNECTIONS_KEY, JSON.stringify(connections));
}

export interface SSHExportResult {
  count: number;
  portableCount: number;
  missingCredentialCount: number;
  mobileReadyCount: number;
  mobileUnsupportedCount: number;
}

export function formatSSHExportResult(result: SSHExportResult): string {
  const success = `${result.count} ${t('sshExportCount')}`;
  const warnings: string[] = [];
  if (result.missingCredentialCount > 0) {
    warnings.push(t('sshExportMissingCredential').replace(
      '{count}', String(result.missingCredentialCount),
    ));
  }
  if (result.mobileUnsupportedCount > 0) {
    warnings.push(t('sshExportMobileUnsupported').replace(
      '{count}', String(result.mobileUnsupportedCount),
    ));
  }
  return warnings.length > 0 ? `${success}\n${warnings.join('\n')}` : success;
}

export async function exportConnectionsToFile(): Promise<SSHExportResult | null | undefined> {
  const connections = loadSavedConnections();
  if (connections.length === 0) return undefined;
  return invoke<SSHExportResult | null>('export_ssh_connections', {
    connectionIds: connectionIdsForConfigs(connections),
  });
}

export async function importConnectionsFromJSON(json: string): Promise<{ count: number }> {
  const data = JSON.parse(json);
  if (!data || data.version !== 1 || !Array.isArray(data.connections)) {
    throw new Error('Invalid format');
  }
  if (json.length > 16 * 1024 * 1024 || data.connections.length > 1_000) {
    throw new Error('Invalid format');
  }
  const imported = data.connections as Array<SSHConnectionConfig & { id?: unknown }>;
  const existing = loadSavedConnections();
  let count = 0;
  for (const conn of imported) {
    if (!conn.name || !conn.host || !conn.username) continue;
    // Validate field types and ranges to prevent malformed data injection
    if (typeof conn.name !== 'string' || typeof conn.host !== 'string' || typeof conn.username !== 'string') continue;
    if (conn.name.length > 256 || conn.host.length > 256 || conn.username.length > 128) continue;
    if (conn.port !== undefined && (typeof conn.port !== 'number' || conn.port < 1 || conn.port > 65535)) continue;
    if (conn.authMethod !== 'password' && conn.authMethod !== 'key') continue;
    // A package id is useful to mobile clients, but a desktop import binds by
    // the local name map so an untrusted file cannot collide with another
    // native vault entry by choosing its id.
    const localId = existing.find(item => item.name === conn.name)?.serverConnectionId;
    const localConfig = { ...conn, serverConnectionId: localId, id: undefined };
    await syncUpsert(localConfig);
    const idx = existing.findIndex((c) => c.name === conn.name);
    const stripped = stripSecrets({
      ...localConfig,
      serverConnectionId: existingConnectionId(conn.name),
      // The local entry's date wins; the file's is only trusted as a number.
      addedAt: idx >= 0 ? existing[idx].addedAt
        : typeof conn.addedAt === 'number' && Number.isFinite(conn.addedAt) ? conn.addedAt : Date.now(),
    });
    if (idx >= 0) {
      existing[idx] = stripped;
    } else {
      existing.push(stripped);
    }
    count++;
  }
  localStorage.setItem(SSH_CONNECTIONS_KEY, JSON.stringify(existing));
  return { count };
}

// --- Recent (history) connections ---
const SSH_RECENT_KEY = 'meterm-ssh-recent';
const MAX_RECENT = 5;

export function loadRecentConnections(): SSHConnectionConfig[] {
  try {
    const raw = localStorage.getItem(SSH_RECENT_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

function saveRecentConnections(connections: SSHConnectionConfig[]): void {
  // Recent connections: strip secrets (they can be loaded from saved connections' keychain entry)
  const stripped = connections.map(stripSecrets);
  localStorage.setItem(SSH_RECENT_KEY, JSON.stringify(stripped));
}

export function removeRecentConnection(host: string, port: number, username: string): void {
  const conns = loadRecentConnections().filter(
    (c) => !(c.host === host && c.port === port && c.username === username),
  );
  saveRecentConnections(conns);
}

export function addRecentConnection(config: SSHConnectionConfig): void {
  let recent = loadRecentConnections();
  // Deduplicate by host+port+username
  recent = recent.filter(
    (c) => !(c.host === config.host && c.port === config.port && c.username === config.username),
  );
  recent.unshift(config);
  if (recent.length > MAX_RECENT) recent.length = MAX_RECENT;
  saveRecentConnections(recent);
}

export async function createSSHSession(config: SSHConnectionConfig, trustedFingerprint?: string, replaceHostKey = false): Promise<string> {
  // Saved metadata-only connections are routed through ssh-saved-session.ts;
  // this raw command is only for credentials the user just entered.
  const resolvedConfig = config;
  if (resolvedConfig.authMethod === 'key'
    && !resolvedConfig.privateKey
    && !resolvedConfig.usesDesktopKeyLadder) {
    throw new Error(t('sshKeySourceRequired'));
  }
  const raw = await invoke<string>('create_ssh_session', {
    host: resolvedConfig.host,
    port: resolvedConfig.port,
    username: resolvedConfig.username,
    authMethod: resolvedConfig.authMethod,
    password: resolvedConfig.password || null,
    privateKey: resolvedConfig.privateKey || null,
    passphrase: resolvedConfig.passphrase || null,
    trustedFingerprint: trustedFingerprint || null,
    replaceHostKey,
    skipShellHook: resolvedConfig.skipShellHook || null,
    multiplexSftp: resolvedConfig.multiplexSftp || null,
    proxyType: resolvedConfig.proxyType || null,
    proxyHost: resolvedConfig.proxyHost || null,
    proxyPort: resolvedConfig.proxyPort || null,
    proxyUsername: resolvedConfig.proxyUsername || null,
    proxyPassword: resolvedConfig.proxyPassword || null,
  });
  const parsed = JSON.parse(raw);

  // Check for host key verification errors
  if (parsed.error === 'host_key_unknown' || parsed.error === 'host_key_mismatch') {
    const hkErr = parsed as HostKeyError;
    const changed = hkErr.error === 'host_key_mismatch';
    if (trustedFingerprint || (changed && !canReplaceSSHHostKey())) {
      throw new Error(t('sshHostKeyMismatchMsg')
        .replace('{hostname}', hkErr.hostname)
        .replace('{fingerprint}', hkErr.fingerprint)
        .replace('{keyType}', hkErr.key_type));
    }
    const confirmed = await showHostKeyConfirmDialog(hkErr.hostname, hkErr.fingerprint, hkErr.key_type, changed);
    if (!confirmed) {
      throw new Error('Connection cancelled by user');
    }
    // Retry with trusted fingerprint — pass resolved secrets in config to avoid re-loading
    return createSSHSession(resolvedConfig, hkErr.fingerprint, changed);
  }

  const resp = parsed as SSHSessionCreateResponse;
  if (typeof resp.id !== 'string' || !resp.id) {
    throw new Error(typeof parsed.error === 'string' ? parsed.error : t('sshFailed'));
  }
  lastAuthMethodUsed = resp.auth_method_used;
  return resp.id;
}

export function canReplaceSSHHostKey(): boolean {
  const platform = navigator.userAgent.toLowerCase();
  return platform.includes('windows') || platform.includes('macintosh') || platform.includes('mac os');
}

export function showHostKeyConfirmDialog(
  hostname: string,
  fingerprint: string,
  keyType: string,
  changed = false,
): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'ssh-modal-overlay';
    overlay.style.zIndex = '10001';

    const dialog = document.createElement('div');
    dialog.className = 'ssh-modal';
    dialog.style.maxWidth = '500px';
    dialog.style.width = '500px';

    const title = document.createElement('h3');
    title.textContent = t(changed ? 'sshHostKeyChangedTitle' : 'sshHostKeyUnknownTitle');
    title.style.marginBottom = '12px';
    dialog.appendChild(title);

    const msg = document.createElement('p');
    msg.textContent = t(changed ? 'sshHostKeyChangedMsg' : 'sshHostKeyUnknownMsg').replace('{hostname}', hostname);
    msg.style.marginBottom = '12px';
    msg.style.lineHeight = '1.5';
    dialog.appendChild(msg);

    const infoBox = document.createElement('div');
    infoBox.style.cssText = 'background:rgba(var(--bg-card-hover),1);padding:12px;border-radius:6px;margin-bottom:16px;font-family:var(--font-mono);font-size:12px;word-break:break-all;';
    const displayFingerprint = changed && !fingerprint.startsWith('SHA256:') ? `SHA256:${fingerprint}` : fingerprint;
    infoBox.innerHTML = `<div style="margin-bottom:4px"><strong>${t('sshHostKeyType')}:</strong> ${escapeHtml(keyType)}</div><div><strong>${t('sshHostKeyFingerprint')}:</strong> ${escapeHtml(displayFingerprint)}</div>`;
    dialog.appendChild(infoBox);

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'ssh-btn ssh-btn-secondary';
    cancelBtn.textContent = t('sshUnsavedCancel');
    cancelBtn.onclick = () => { overlay.remove(); resolve(false); };
    btnRow.appendChild(cancelBtn);

    const trustBtn = document.createElement('button');
    trustBtn.className = 'ssh-btn ssh-btn-primary';
    trustBtn.textContent = t(changed ? 'sshHostKeyReplace' : 'sshHostKeyTrust');
    trustBtn.onclick = () => { overlay.remove(); resolve(true); };
    btnRow.appendChild(trustBtn);

    dialog.appendChild(btnRow);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) { overlay.remove(); resolve(false); } });
  });
}

// Event types for SSH home page
export interface SSHSaveOptions {
  group: string;
  onSaved?: (config: SSHConnectionConfig) => void;
}

export function finishSSHSave(config: SSHConnectionConfig, options: SSHSaveOptions): void {
  if (options.group) setConnectionGroup(sshKey(config.name), options.group);
  else removeConnectionGroup(sshKey(config.name));
  document.dispatchEvent(new CustomEvent('ssh-connections-changed'));
  options.onSaved?.(config);
}

// Native upsert commits registry and vault together. An unclassified error
// cannot tell us which write failed. Never echo native error contents.
export function sshSaveFailureKey(error: unknown) {
  const text = String(error);
  if (/cancelled|canceled|用户取消/i.test(text)) return 'sshSaveCancelled';
  if (/credential|keychain|vault|identity confirmation|钥匙串/i.test(text)) return 'sshCredentialSaveFailed';
  if (/SSH profile write failed|connection already exists|stale SSH connection|connection changed|quotaexceeded|securityerror/i.test(text)) return 'sshProfileSaveFailed';
  return 'sshSaveUnconfirmed';
}

type SSHConnectHandler = (config: SSHConnectionConfig, options?: SSHSaveOptions) => void;
let onConnectHandler: SSHConnectHandler | null = null;

export function setSSHConnectHandler(handler: (config: SSHConnectionConfig, retryTab?: undefined, options?: SSHSaveOptions) => void): void {
  onConnectHandler = (config, options) => handler(config, undefined, options);
}

export function getSSHConnectHandler(): SSHConnectHandler | null {
  return onConnectHandler;
}

export async function testSSHConnection(config: SSHConnectionConfig, trustedFingerprint?: string, replaceHostKey = false): Promise<{ ok: boolean; error?: string }> {
  const resolvedConfig = config;
  if (resolvedConfig.authMethod === 'key'
    && !resolvedConfig.privateKey
    && !resolvedConfig.usesDesktopKeyLadder) {
    return { ok: false, error: t('sshKeySourceRequired') };
  }
  const raw = await invoke<string>('test_ssh_connection', {
    host: resolvedConfig.host,
    port: resolvedConfig.port,
    username: resolvedConfig.username,
    authMethod: resolvedConfig.authMethod,
    password: resolvedConfig.password || null,
    privateKey: resolvedConfig.privateKey || null,
    passphrase: resolvedConfig.passphrase || null,
    trustedFingerprint: trustedFingerprint || null,
    replaceHostKey,
    proxyType: resolvedConfig.proxyType || null,
    proxyHost: resolvedConfig.proxyHost || null,
    proxyPort: resolvedConfig.proxyPort || null,
    proxyUsername: resolvedConfig.proxyUsername || null,
    proxyPassword: resolvedConfig.proxyPassword || null,
  });
  const parsed = JSON.parse(raw);

  // Check for host key verification errors
  if (parsed.error === 'host_key_unknown' || parsed.error === 'host_key_mismatch') {
    const hkErr = parsed as HostKeyError;
    const changed = hkErr.error === 'host_key_mismatch';
    if (trustedFingerprint || (changed && !canReplaceSSHHostKey())) {
      return { ok: false, error: t('sshHostKeyMismatchMsg')
        .replace('{hostname}', hkErr.hostname)
        .replace('{fingerprint}', hkErr.fingerprint)
        .replace('{keyType}', hkErr.key_type) };
    }
    const confirmed = await showHostKeyConfirmDialog(hkErr.hostname, hkErr.fingerprint, hkErr.key_type, changed);
    if (!confirmed) {
      return { ok: false, error: 'Connection cancelled by user' };
    }
    // Retry with trusted fingerprint
    return testSSHConnection(resolvedConfig, hkErr.fingerprint, changed);
  }

  return parsed as { ok: boolean; error?: string };
}

/**
 * Show a dialog when SSH auth fails (e.g. password changed), let user enter
 * new password, and return it. Returns null if user cancels.
 */
export function showAuthFailedDialog(config: SSHConnectionConfig): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'ssh-modal-overlay';
    overlay.style.zIndex = '10001';

    const dialog = document.createElement('div');
    dialog.className = 'ssh-modal';
    dialog.style.maxWidth = '420px';

    const title = document.createElement('h3');
    title.textContent = t('sshAuthFailedTitle');
    title.style.margin = '0 0 12px';
    dialog.appendChild(title);

    const msg = document.createElement('p');
    msg.style.cssText = 'margin:0 0 16px;font-size:13px;color:var(--text-secondary);line-height:1.5;';
    msg.textContent = t('sshAuthFailedMsg')
      .replace('{username}', config.username)
      .replace('{host}', config.host);
    dialog.appendChild(msg);

    const pwdInput = document.createElement('input');
    pwdInput.type = 'password';
    pwdInput.className = 'ssh-input';
    pwdInput.autocapitalize = 'off';
    pwdInput.autocomplete = 'off';
    pwdInput.setAttribute('autocorrect', 'off');
    pwdInput.spellcheck = false;
    pwdInput.placeholder = t('sshPassword');
    pwdInput.style.marginBottom = '16px';
    dialog.appendChild(pwdInput);

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'ssh-btn ssh-btn-secondary';
    cancelBtn.textContent = t('sshUnsavedCancel');
    cancelBtn.onclick = () => { overlay.remove(); resolve(null); };

    const retryBtn = document.createElement('button');
    retryBtn.className = 'ssh-btn ssh-btn-primary';
    retryBtn.textContent = t('sshAuthFailedRetry');
    retryBtn.onclick = () => {
      const pwd = pwdInput.value;
      overlay.remove();
      resolve(pwd || null);
    };

    pwdInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') retryBtn.click();
      if (e.key === 'Escape') cancelBtn.click();
    });

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(retryBtn);
    dialog.appendChild(btnRow);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) { overlay.remove(); resolve(null); }
    });

    setTimeout(() => pwdInput.focus(), 50);
  });
}

/**
 * Build the SSH connection form.
 *
 * `onSaved` runs after every successful save — the plain "save" and "connect and
 * save" buttons both write the store and then announce it on the document. It
 * exists because that announcement stays inside this window: a caller that is not
 * the window running `setupDomEventListeners` (the standalone connection list)
 * hears nothing and would keep rendering the row it was built from. The callback
 * is the caller's own signal to re-render.
 */
function createConnectionForm(
  prefill?: SSHConnectionConfig,
  onSubmit?: SSHConnectHandler,
  onSaved?: (config: SSHConnectionConfig) => void,
  options: { embedded?: boolean } = {},
): HTMLDivElement {
  const form = document.createElement('div');
  form.className = supportsConnectionWorkflow ? 'ssh-form ssh-editor' : 'ssh-form';

  // The inline editor and the dialog may coexist. Labels must target their own form.
  const fieldId = (name: string) => (options.embedded ? 'ssh-inline-' : 'ssh-') + name;

  // Connection name
  const nameGroup = document.createElement('div');
  nameGroup.className = 'ssh-form-group';
  const nameLabel = document.createElement('label');
  nameLabel.textContent = t('sshConnectionName');
  nameLabel.setAttribute('for', fieldId('name'));
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.id = fieldId('name');
  nameInput.className = 'ssh-input';
  nameInput.autocapitalize = 'off';
  nameInput.autocomplete = 'off';
  nameInput.setAttribute('autocorrect', 'off');
  nameInput.spellcheck = false;
  nameInput.value = prefill?.name || '';
  nameGroup.appendChild(nameLabel);
  nameGroup.appendChild(nameInput);
  const identity = document.createElement('div');
  identity.className = 'ssh-form-row ssh-identity';
  if (supportsConnectionWorkflow) {
    identity.appendChild(nameGroup);
    form.appendChild(identity);
  } else form.appendChild(nameGroup);

  // Host + Port row
  const hostRow = document.createElement('div');
  hostRow.className = 'ssh-form-row';

  const hostGroup = document.createElement('div');
  hostGroup.className = 'ssh-form-group ssh-form-group-flex';
  const hostLabel = document.createElement('label');
  hostLabel.textContent = t('sshHost');
  hostLabel.setAttribute('for', fieldId('host'));
  const hostInput = document.createElement('input');
  hostInput.type = 'text';
  hostInput.id = fieldId('host');
  hostInput.className = 'ssh-input';
  hostInput.autocapitalize = 'off';
  hostInput.autocomplete = 'off';
  hostInput.setAttribute('autocorrect', 'off');
  hostInput.spellcheck = false;
  hostInput.value = prefill?.host || '';
  hostInput.placeholder = '192.168.1.1';
  hostGroup.appendChild(hostLabel);
  hostGroup.appendChild(hostInput);

  const portGroup = document.createElement('div');
  portGroup.className = 'ssh-form-group ssh-form-group-port';
  const portLabel = document.createElement('label');
  portLabel.textContent = t('sshPort');
  portLabel.setAttribute('for', fieldId('port'));
  const portInput = document.createElement('input');
  portInput.type = 'text';
  portInput.inputMode = 'numeric';
  portInput.pattern = '[0-9]*';
  portInput.id = fieldId('port');
  portInput.className = 'ssh-input';
  portInput.value = String(prefill?.port || 22);
  // Select all on focus so paste replaces the default value
  portInput.addEventListener('focus', () => portInput.select());
  // Filter non-digits and clamp to valid port range on input
  if (!supportsConnectionWorkflow) portInput.addEventListener('input', () => {
    const digits = portInput.value.replace(/\D/g, '');
    const num = parseInt(digits, 10);
    if (!digits || isNaN(num)) {
      portInput.value = '';
    } else if (num > 65535) {
      portInput.value = '65535';
    } else {
      portInput.value = String(num);
    }
  });
  // Restore default on blur if empty
  if (!supportsConnectionWorkflow) portInput.addEventListener('blur', () => {
    const num = parseInt(portInput.value, 10);
    if (!portInput.value || isNaN(num) || num < 1) {
      portInput.value = '22';
    }
  });
  portGroup.appendChild(portLabel);
  portGroup.appendChild(portInput);

  hostRow.appendChild(hostGroup);
  hostRow.appendChild(portGroup);
  form.appendChild(hostRow);

  // Username + Credential + Auth toggle row
  const credRow = document.createElement('div');
  credRow.className = 'ssh-form-row';

  const userGroup = document.createElement('div');
  userGroup.className = 'ssh-form-group ssh-form-group-flex';
  const userLabel = document.createElement('label');
  userLabel.textContent = t('sshUsername');
  userLabel.setAttribute('for', fieldId('username'));
  const userInput = document.createElement('input');
  userInput.type = 'text';
  userInput.id = fieldId('username');
  userInput.className = 'ssh-input';
  userInput.autocapitalize = 'off';
  userInput.autocomplete = 'off';
  userInput.setAttribute('autocorrect', 'off');
  userInput.spellcheck = false;
  userInput.value = prefill?.username || '';
  userInput.placeholder = 'root';
  userGroup.appendChild(userLabel);
  userGroup.appendChild(userInput);

  const credGroup = document.createElement('div');
  credGroup.className = 'ssh-form-group ssh-form-group-flex';

  // Shared authentication state for the desktop picker and legacy icon toggle.
  const authSelect = document.createElement('select');
  authSelect.id = fieldId('authMethod');
  authSelect.style.display = 'none';
  const optPwd = document.createElement('option');
  optPwd.value = 'password';
  const optKey = document.createElement('option');
  optKey.value = 'key';
  authSelect.appendChild(optPwd);
  authSelect.appendChild(optKey);
  authSelect.value = prefill?.authMethod || 'password';

  const credLabel = document.createElement('label');
  credLabel.id = fieldId('cred-label');
  credLabel.textContent = authSelect.value === 'password' ? t('sshPassword') : t('sshPrivateKey');

  const credInputWrap = document.createElement('div');
  credInputWrap.className = 'ssh-cred-input-wrap';

  const pwdInput = document.createElement('input');
  pwdInput.type = 'password';
  pwdInput.id = fieldId('password');
  pwdInput.className = 'ssh-input';
  pwdInput.autocapitalize = 'off';
  pwdInput.autocomplete = 'off';
  pwdInput.setAttribute('autocorrect', 'off');
  pwdInput.spellcheck = false;
  pwdInput.value = prefill?.password || '';

  // Password visibility toggle (eye icon)
  const pwdToggleBtn = document.createElement('button');
  pwdToggleBtn.type = 'button';
  pwdToggleBtn.className = 'ssh-pwd-toggle';
  pwdToggleBtn.title = t('sshShowPassword');
  const eyeOpenSvg = uiIcon('eye', 16, 'ssh-pwd-icon ssh-pwd-icon-show');
  const eyeClosedSvg = uiIcon('eyeOff', 16, 'ssh-pwd-icon ssh-pwd-icon-hide');
  pwdToggleBtn.innerHTML = eyeOpenSvg + eyeClosedSvg;
  pwdToggleBtn.addEventListener('click', () => {
    const isHidden = pwdInput.type === 'password';
    pwdToggleBtn.title = isHidden ? t('sshHidePassword') : t('sshShowPassword');
    pwdInput.type = isHidden ? 'text' : 'password';
    pwdToggleBtn.classList.toggle('is-visible', isHidden);
  });

  const keyInput = document.createElement('input');
  keyInput.type = 'text';
  keyInput.id = fieldId('privateKey');
  keyInput.className = 'ssh-input';
  keyInput.autocapitalize = 'off';
  keyInput.autocomplete = 'off';
  keyInput.setAttribute('autocorrect', 'off');
  keyInput.spellcheck = false;
  keyInput.value = prefill?.privateKey || '';
  keyInput.placeholder = t('sshKeyPlaceholderDefault');
  keyInput.style.display = 'none';

  // Browse button — native file picker rooted at ~/.ssh/. Private keys
  // have no standard extension, so we don't apply a filter; show all.
  const keyBrowseBtn = document.createElement('button');
  keyBrowseBtn.type = 'button';
  keyBrowseBtn.className = 'ssh-key-browse';
  keyBrowseBtn.title = t('sshKeyBrowse');
  keyBrowseBtn.style.display = 'none';
  keyBrowseBtn.innerHTML = uiIcon('folderOpen', 16);
  keyBrowseBtn.addEventListener('click', async () => {
    try {
      let defaultDir: string | undefined;
      try {
        const home = await homeDir();
        defaultDir = await joinPath(home, '.ssh');
      } catch {/* fall through — dialog opens at default location */}
      const selected = await openFileDialog({
        multiple: false,
        directory: false,
        defaultPath: defaultDir,
        title: t('sshKeyBrowseTitle'),
      });
      if (typeof selected === 'string' && selected) {
        keyInput.value = selected;
      }
    } catch {
      console.warn('[ssh] key browse failed');
    }
  });

  // Agent status badge — small chip showing whether ssh-agent is loaded.
  const agentBadge = document.createElement('span');
  agentBadge.className = 'ssh-agent-badge';
  agentBadge.style.display = 'none';

  // Auth toggle button with SVG icons
  const authToggleBtn = document.createElement('button');
  authToggleBtn.type = 'button';
  authToggleBtn.className = 'ssh-auth-toggle';
  authToggleBtn.title = authSelect.value === 'password' ? t('sshAuthKey') : t('sshAuthPassword');

  // Password icon (lock)
  const svgPwd = uiIcon('lockKeyhole', 16, 'ssh-auth-icon ssh-auth-icon-pwd');
  // Key icon
  const svgKey = uiIcon('keyRound', 16, 'ssh-auth-icon ssh-auth-icon-key');
  authToggleBtn.innerHTML = svgPwd + svgKey;

  credInputWrap.appendChild(pwdInput);
  credInputWrap.appendChild(pwdToggleBtn);
  credInputWrap.appendChild(keyInput);
  credInputWrap.appendChild(keyBrowseBtn);
  credInputWrap.appendChild(agentBadge);
  if (!supportsConnectionWorkflow) credInputWrap.append(authToggleBtn, authSelect);

  credGroup.appendChild(credLabel);
  credGroup.appendChild(credInputWrap);

  credRow.appendChild(userGroup);
  if (supportsConnectionWorkflow) {
    const method = document.createElement('label');
    method.className = 'ssh-form-group ssh-auth-method';
    method.textContent = t('sshAuthMethod');
    authSelect.style.display = '';
    authSelect.className = 'ssh-select';
    optPwd.textContent = t('sshAuthPassword');
    optKey.textContent = t('sshAuthKey');
    method.appendChild(authSelect);
    credRow.appendChild(method);
    credGroup.className = 'ssh-form-group';
    form.append(credRow, credGroup);
  } else {
    credRow.appendChild(credGroup);
    form.appendChild(credRow);
  }

  // Selecting the desktop key ladder is a distinct broker capability. Keep it
  // explicit so an absent/lost inline PEM can never silently become agent use.
  const keyLadderRow = document.createElement('label');
  keyLadderRow.style.display = 'none';
  keyLadderRow.style.alignItems = 'center';
  keyLadderRow.style.gap = '8px';
  keyLadderRow.style.fontSize = '12px';
  const keyLadderCheckbox = document.createElement('input');
  keyLadderCheckbox.type = 'checkbox';
  keyLadderCheckbox.id = fieldId('use-desktop-key-ladder');
  keyLadderCheckbox.checked = prefill?.usesDesktopKeyLadder === true;
  const keyLadderText = document.createElement('span');
  keyLadderText.textContent = t('sshUseDesktopKeyLadder');
  keyLadderRow.append(keyLadderCheckbox, keyLadderText);
  form.appendChild(keyLadderRow);

  const syncKeySourceControls = () => {
    const keyMode = authSelect.value === 'key';
    keyLadderRow.style.display = keyMode ? 'flex' : 'none';
    const ladder = keyMode && keyLadderCheckbox.checked;
    if (ladder) keyInput.value = '';
    keyInput.disabled = ladder;
    keyBrowseBtn.disabled = ladder;
  };
  keyLadderCheckbox.addEventListener('change', syncKeySourceControls);
  keyInput.addEventListener('input', () => {
    if (keyInput.value) keyLadderCheckbox.checked = false;
    syncKeySourceControls();
  });

  // Toggle auth fields
  const toggleAuth = () => {
    const isPassword = authSelect.value === 'password';
    pwdInput.style.display = isPassword ? '' : 'none';
    pwdToggleBtn.style.display = isPassword ? '' : 'none';
    keyInput.style.display = isPassword ? 'none' : '';
    keyBrowseBtn.style.display = isPassword ? 'none' : '';
    agentBadge.style.display = isPassword ? 'none' : (agentBadge.dataset.ready === '1' ? '' : 'none');
    credLabel.htmlFor = isPassword ? pwdInput.id : keyInput.id;
    if (!isPassword) {
      pwdInput.type = 'password';
      pwdToggleBtn.title = t('sshShowPassword');
      pwdToggleBtn.classList.toggle('is-visible', false);
    }
    credLabel.textContent = isPassword ? t('sshPassword') : t('sshPrivateKey');
    authToggleBtn.title = isPassword ? t('sshAuthKey') : t('sshAuthPassword');
    // Toggle icon: show lock for password mode, key for key mode
    authToggleBtn.classList.toggle('is-key', !isPassword);
    // First time entering key mode → probe agent + default key for badge/placeholder.
    if (!isPassword && agentBadge.dataset.probed !== '1') {
      agentBadge.dataset.probed = '1';
      void refreshKeyHints(keyInput, agentBadge);
    }
    syncKeySourceControls();
  };
  toggleAuth();
  authSelect.addEventListener('change', toggleAuth);

  authToggleBtn.addEventListener('click', () => {
    authSelect.value = authSelect.value === 'password' ? 'key' : 'password';
    toggleAuth();
  });

  // Status message area
  const statusMsg = document.createElement('div');
  statusMsg.className = 'ssh-form-status';
  statusMsg.id = fieldId('form-status');
  statusMsg.setAttribute('role', 'status');
  if (!supportsConnectionWorkflow) form.appendChild(statusMsg);

  // ── Proxy settings (collapsible) ──
  const proxySection = document.createElement('details');
  proxySection.className = 'ssh-proxy-section';
  const proxySummary = document.createElement('summary');
  proxySummary.className = 'ssh-proxy-summary';
  const proxyArrow = document.createElement('span');
  proxyArrow.className = 'ssh-proxy-arrow';
  const route = document.createElement('span');
  route.className = 'ssh-proxy-route';
  if (supportsConnectionWorkflow) {
    proxyArrow.innerHTML = uiIcon('chevronRight', 14);
    proxySummary.append(proxyArrow, t('sshProxySettings'), route);
  } else {
    proxyArrow.textContent = '▾';
    proxySummary.append(t('advancedOptions'), proxyArrow);
  }
  proxySection.appendChild(proxySummary);

  // Proxy type selector
  const proxyTypeGroup = document.createElement('div');
  proxyTypeGroup.className = 'ssh-form-group';
  const proxyTypeLabel = document.createElement('label');
  proxyTypeLabel.textContent = t('sshProxyType');
  const proxyTypeSelect = document.createElement('select');
  proxyTypeSelect.id = fieldId('proxy-type');
  proxyTypeLabel.htmlFor = proxyTypeSelect.id;
  proxyTypeSelect.className = 'ssh-input';
  for (const [val, label] of [['', t('sshProxyNone')], ['socks5', 'SOCKS5'], ['http', 'HTTP CONNECT']]) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    if (val === (prefill?.proxyType || '')) opt.selected = true;
    proxyTypeSelect.appendChild(opt);
  }
  proxyTypeGroup.appendChild(proxyTypeLabel);
  proxyTypeGroup.appendChild(proxyTypeSelect);
  proxySection.appendChild(proxyTypeGroup);

  // Proxy host + port row (same structure as SSH host + port)
  const proxyHostRow = document.createElement('div');
  proxyHostRow.className = 'ssh-form-row';
  proxyHostRow.style.display = prefill?.proxyType ? '' : 'none';

  const proxyHostGroup = document.createElement('div');
  proxyHostGroup.className = 'ssh-form-group ssh-form-group-flex';
  const proxyHostLabel = document.createElement('label');
  proxyHostLabel.textContent = t('sshProxyHost');
  const proxyHostInput = document.createElement('input');
  proxyHostInput.type = 'text';
  proxyHostInput.id = fieldId('proxy-host');
  proxyHostLabel.htmlFor = proxyHostInput.id;
  proxyHostInput.className = 'ssh-input';
  proxyHostInput.value = prefill?.proxyHost || '';
  proxyHostInput.placeholder = '127.0.0.1';
  proxyHostInput.autocomplete = 'off';
  proxyHostGroup.appendChild(proxyHostLabel);
  proxyHostGroup.appendChild(proxyHostInput);

  const proxyPortGroup = document.createElement('div');
  proxyPortGroup.className = 'ssh-form-group ssh-form-group-port';
  const proxyPortLabel = document.createElement('label');
  proxyPortLabel.textContent = t('sshProxyPort');
  const proxyPortInput = document.createElement('input');
  proxyPortInput.type = 'text';
  proxyPortInput.inputMode = 'numeric';
  proxyPortInput.pattern = '[0-9]*';
  proxyPortInput.id = fieldId('proxy-port');
  proxyPortLabel.htmlFor = proxyPortInput.id;
  proxyPortInput.className = 'ssh-input';
  proxyPortInput.value = prefill?.proxyPort ? String(prefill.proxyPort) : '';
  proxyPortInput.placeholder = '1080';
  proxyPortInput.addEventListener('focus', () => proxyPortInput.select());
  if (!supportsConnectionWorkflow) proxyPortInput.addEventListener('input', () => {
    const digits = proxyPortInput.value.replace(/\D/g, '');
    const num = parseInt(digits, 10);
    if (!digits || isNaN(num)) { proxyPortInput.value = ''; }
    else if (num > 65535) { proxyPortInput.value = '65535'; }
    else { proxyPortInput.value = String(num); }
  });
  proxyPortGroup.appendChild(proxyPortLabel);
  proxyPortGroup.appendChild(proxyPortInput);

  proxyHostRow.appendChild(proxyHostGroup);
  proxyHostRow.appendChild(proxyPortGroup);
  proxySection.appendChild(proxyHostRow);

  // Proxy username + password row (same structure as SSH username + password)
  const proxyAuthRow = document.createElement('div');
  proxyAuthRow.className = 'ssh-form-row';
  proxyAuthRow.style.display = prefill?.proxyType ? '' : 'none';

  const proxyUserGroup = document.createElement('div');
  proxyUserGroup.className = 'ssh-form-group ssh-form-group-flex';
  const proxyUserLabel = document.createElement('label');
  proxyUserLabel.textContent = t('sshProxyUsername');
  const proxyUserInput = document.createElement('input');
  proxyUserInput.type = 'text';
  proxyUserInput.id = fieldId('proxy-username');
  proxyUserLabel.htmlFor = proxyUserInput.id;
  proxyUserInput.className = 'ssh-input';
  proxyUserInput.value = prefill?.proxyUsername || '';
  proxyUserInput.autocomplete = 'off';
  proxyUserGroup.appendChild(proxyUserLabel);
  proxyUserGroup.appendChild(proxyUserInput);

  const proxyPassGroup = document.createElement('div');
  proxyPassGroup.className = 'ssh-form-group ssh-form-group-flex';
  const proxyPassLabel = document.createElement('label');
  proxyPassLabel.textContent = t('sshProxyPassword');
  const proxyPassInput = document.createElement('input');
  proxyPassInput.type = 'password';
  proxyPassInput.id = fieldId('proxy-password');
  proxyPassLabel.htmlFor = proxyPassInput.id;
  proxyPassInput.className = 'ssh-input';
  proxyPassInput.value = prefill?.proxyPassword || '';
  proxyPassGroup.appendChild(proxyPassLabel);
  proxyPassGroup.appendChild(proxyPassInput);

  proxyAuthRow.appendChild(proxyUserGroup);
  proxyAuthRow.appendChild(proxyPassGroup);
  proxySection.appendChild(proxyAuthRow);

  const updateRoute = () => {
    route.textContent = proxyTypeSelect.selectedOptions?.[0]?.textContent || t('sshProxyNone');
  };
  updateRoute();
  proxyTypeSelect.addEventListener('change', () => {
    updateRoute();
    const show = proxyTypeSelect.value !== '';
    proxyHostRow.style.display = show ? '' : 'none';
    proxyAuthRow.style.display = show ? '' : 'none';
  });

  if (prefill?.proxyType) proxySection.open = true;
  if (!supportsConnectionWorkflow) form.appendChild(proxySection);

  // Read through this form's own elements, never `document.getElementById`: the
  // home page embeds a form while the modal can open another, and an id lookup
  // would read whichever of the two comes first in the document.
  const readFormConfig = (): SSHConnectionConfig => ({
    serverConnectionId: prefill?.serverConnectionId,
    name: nameInput.value || 'Unnamed',
    host: hostInput.value,
    port: parseInt(portInput.value) || 22,
    username: userInput.value,
    authMethod: authSelect.value as 'password' | 'key',
    usesDesktopKeyLadder: authSelect.value === 'key' && keyLadderCheckbox.checked,
    password: pwdInput.value,
    privateKey: keyLadderCheckbox.checked ? undefined : keyInput.value,
    proxyType: proxyTypeSelect.value || undefined,
    proxyHost: proxyHostInput.value || undefined,
    proxyPort: parseInt(proxyPortInput.value) || undefined,
    proxyUsername: proxyUserInput.value || undefined,
    proxyPassword: proxyPassInput.value || undefined,
    skipShellHook: prefill?.skipShellHook,
    multiplexSftp: prefill?.multiplexSftp,
  });

  const showStatus = (msg: string, type: 'success' | 'error' | 'info') => {
    statusMsg.textContent = msg;
    statusMsg.className = `ssh-form-status ssh-status-${type}`;
  };

  const clearStatus = () => {
    statusMsg.textContent = '';
    statusMsg.className = 'ssh-form-status';
  };

  // ── Group selector ──
  const groupRow = document.createElement('div');
  groupRow.className = supportsConnectionWorkflow ? 'ssh-form-group' : 'ssh-form-row ssh-group-row';
  const groupLabel = document.createElement('label');
  groupLabel.className = 'ssh-form-label';
  groupLabel.textContent = supportsConnectionWorkflow ? t('sshGroup') : t('homeGroupMoveToGroup');
  const groupSelect = document.createElement('select');
  groupSelect.id = fieldId('group');
  groupLabel.htmlFor = groupSelect.id;
  groupSelect.className = 'ssh-select ssh-group-select';
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = t('homeGroupUngrouped');
  groupSelect.appendChild(noneOpt);
  for (const g of loadGroupOrder()) {
    const opt = document.createElement('option');
    opt.value = g;
    opt.textContent = g;
    groupSelect.appendChild(opt);
  }
  // Pre-select if editing existing connection
  if (prefill?.name) {
    const currentGroup = getConnectionGroup(sshKey(prefill.name));
    if (currentGroup) groupSelect.value = currentGroup;
  }
  groupRow.appendChild(groupLabel);
  groupRow.appendChild(groupSelect);
  if (supportsConnectionWorkflow) {
    identity.appendChild(groupRow);
    form.append(proxySection, statusMsg);
  } else form.appendChild(groupRow);

  // Buttons row
  const btnRow = document.createElement('div');
  btnRow.className = 'ssh-form-actions';

  // Shared pre-connect test: returns true if connection test passes
  const testConfig = async (config: SSHConnectionConfig) => {
    const [{ testSSHConnectionForConfig }, appState] = await Promise.all([
      import('./ssh-saved-session'),
      import('./app-state'),
    ]);
    return testSSHConnectionForConfig(config, appState.port, appState.authToken);
  };

  // Include hidden inputs and routing options in the unsaved-change guard.
  const snapshot = () => JSON.stringify([readFormConfig(), nameInput.value, portInput.value,
    proxyPortInput.value, keyLadderCheckbox.checked, groupSelect.value]);
  let savedSnapshot = snapshot();
  let invalid: HTMLInputElement | undefined;
  const fieldError = document.createElement('div');
  fieldError.className = 'ssh-field-error';
  fieldError.id = fieldId('field-error');
  fieldError.setAttribute('role', 'alert');
  const resetFeedback = () => {
    invalid?.removeAttribute('aria-invalid');
    invalid?.removeAttribute('aria-describedby');
    fieldError.remove();
    invalid = undefined;
    clearStatus();
  };
  form.addEventListener('input', resetFeedback);
  form.addEventListener('change', resetFeedback);

  function validate(): boolean {
    const reject = (input: HTMLInputElement, message: string) => {
      invalid = input;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', fieldError.id);
      fieldError.textContent = message;
      input.closest('.ssh-form-row')?.after(fieldError);
      input.focus();
      fieldError.scrollIntoView({ block: 'nearest' });
      return false;
    };
    const required = (field: string) => t('sshRequiredField').replace('{field}', field);
    const portValid = (value: string) => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535;
    if (!hostInput.value.trim()) return reject(hostInput, required(t('sshHost')));
    if (!portValid(portInput.value)) return reject(portInput, t('sshInvalidPort'));
    if (!userInput.value.trim()) return reject(userInput, required(t('sshUsername')));
    if (proxyTypeSelect.value) {
      if (!proxyHostInput.value.trim()) {
        proxySection.open = true;
        return reject(proxyHostInput, required(t('sshProxyHost')));
      }
      if (!portValid(proxyPortInput.value)) {
        proxySection.open = true;
        return reject(proxyPortInput, t('sshInvalidPort'));
      }
    }
    return true;
  }

  type Action = 'test' | 'save' | 'connect' | 'connect-save';
  const actionButton = (action: Action, label: string, classes: string) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ssh-btn ' + classes;
    btn.textContent = label;
    btn.onclick = () => runAction(action);
    return btn;
  };
  const testBtn = actionButton('test', t('sshTestConnection'), 'ssh-btn-test');
  const saveBtn = actionButton('save', t('sshSaveConnection'),
    options.embedded && supportsConnectionWorkflow ? 'ssh-btn-primary' : 'ssh-btn-secondary');
  const connectBtn = actionButton('connect', t('sshConnectBtn'), 'ssh-btn-primary');
  const connectSaveBtn = actionButton('connect-save', t('sshConnectAndSave'),
    supportsConnectionWorkflow ? 'ssh-btn-secondary' : 'ssh-btn-primary ssh-btn-connect-save');
  const actions = [testBtn, saveBtn, connectBtn, connectSaveBtn];

  async function runAction(action: Action) {
    if (testBtn.disabled) return;
    resetFeedback();
    if (supportsConnectionWorkflow && !validate()) return;
    const config = readFormConfig();
    if (!config.host || !config.username) return;
    const submitted = snapshot();
    const group = groupSelect.value;
    const current = () => form.isConnected && snapshot() === submitted;
    actions.forEach(btn => { btn.disabled = true; });
    try {
      if (action === 'test') {
        showStatus(t('sshTesting'), 'info');
        testBtn.textContent = t('sshTesting');
        try {
          const result = await testConfig(config);
          if (!current()) return;
          if (!result.ok) {
            const raw = result.error || 'Unknown error';
            const message = /^(ssh_|credential_)/.test(raw) ? failureMessage(raw, getLanguage() === 'zh') : raw;
            showStatus(`${t('sshTestFailed')}: ${message}`, 'error');
            return;
          }
        } catch (err) {
          if (current()) showStatus(`${t('sshTestFailed')}: ${String(err)}`, 'error');
          return;
        }
        showStatus(t('sshTestSuccess'), 'success');
        return;
      }
      if (action !== 'save') {
        // The actual SSH login is the only authentication attempt. The handler
        // persists the authenticated config once, even after password re-entry.
        const saved = (authenticated: SSHConnectionConfig) => {
          // A late completion must not replace a different inline editor or draft.
          if (options.embedded && !current()) return;
          savedSnapshot = submitted;
          onSaved?.(authenticated);
        };
        (onSubmit ?? onConnectHandler)?.(config, action === 'connect-save' ? { group, onSaved: saved } : undefined);
        return;
      }
      try {
        await addConnection(config);
      } catch (error) {
        if (current()) showStatus(t(sshSaveFailureKey(error)), 'error');
        return;
      }
      try {
        finishSSHSave(config, { group });
      } catch {
        if (current()) showStatus(t('sshProfileSaveFailed'), 'error');
        return;
      }
      savedSnapshot = submitted;
      if (!current()) return;
      if (supportsConnectionWorkflow) showStatus(t('sshSavedOk'), 'success');
      onSaved?.(config);
    } finally {
      actions.forEach(btn => { btn.disabled = false; });
      testBtn.textContent = t('sshTestConnection');
    }
  }

  const spacer = document.createElement('div');
  spacer.style.flex = '1';

  btnRow.appendChild(testBtn);
  btnRow.appendChild(spacer);
  btnRow.appendChild(saveBtn);
  // Embedded on the home page the form is only for editing: connecting is the
  // detail view's job, so the form keeps just "test" and "save".
  if (!options.embedded) {
    btnRow.appendChild(connectSaveBtn);
    btnRow.appendChild(connectBtn);
  }
  form.appendChild(btnRow);

  (form as any).__isDirty = () => snapshot() !== savedSnapshot;

  return form;
}

/**
 * The SSH form for embedding in a page (the home page's detail panel) rather
 * than in the modal. Same fields, same save path; `isDirty()` reports unsaved
 * edits so the page can ask before replacing it.
 */
export function createEmbeddedSSHForm(
  prefill: SSHConnectionConfig | undefined,
  onSaved: (config: SSHConnectionConfig) => void,
): { el: HTMLDivElement; isDirty: () => boolean } {
  const el = createConnectionForm(prefill, (config, options) => {
    onConnectHandler?.(config, options);
  }, onSaved, { embedded: true });
  el.classList.add('ssh-form-embedded');
  return { el, isDirty: () => (el as any).__isDirty?.() ?? false };
}

function closeSSHModal(): void {
  document.querySelector('.ssh-modal-overlay')?.remove();
}

/**
 * Open the SSH modal.
 *
 * `onSaved` is passed on to the form and runs after each successful save — see
 * `createConnectionForm`. A caller that renders a connection list uses it to
 * re-render that list, which the save itself cannot do: the store changed, the DOM
 * did not.
 */
export function showSSHModal(
  prefill?: SSHConnectionConfig,
  onSaved?: (config: SSHConnectionConfig) => void,
  connectHere?: SSHConnectHandler,
): void {
  closeSSHModal();

  const overlay = document.createElement('div');
  overlay.className = 'ssh-modal-overlay';

  const modal = document.createElement('div');
  modal.className = 'ssh-modal';

  const header = document.createElement('div');
  header.className = 'ssh-modal-header';
  const title = supportsConnectionWorkflow ? t(prefill ? 'sshEditTitle' : 'sshNewTitle') : t('sshNewConnection');
  header.innerHTML = `<h3>${title}</h3>`;
  modal.tabIndex = -1;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-label', title);

  const formEl = createConnectionForm(prefill, (config, options) => {
    const connect = connectHere ?? onConnectHandler;
    if (connect) {
      connect(config, options);
      closeSSHModal();
    }
  }, onSaved);

  const body = document.createElement('div');
  body.className = 'ssh-modal-body';
  body.appendChild(formEl);

  // Guarded close: check dirty state before closing
  let confirmOpen = false;
  const guardedClose = () => {
    if (confirmOpen) return;
    const isDirty = (formEl as any).__isDirty?.() ?? false;
    if (!isDirty) {
      closeSSHModal();
      return;
    }
    confirmOpen = true;
    const previousFocus = document.activeElement;
    // Show inline confirm bar
    const confirmBar = document.createElement('div');
    confirmBar.className = 'ssh-confirm-bar';
    const msgSpan = document.createElement('span');
    msgSpan.className = 'ssh-confirm-msg';
    msgSpan.textContent = t('sshUnsavedConfirm');
    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'ssh-btn ssh-btn-secondary ssh-btn-sm';
    cancelBtn.textContent = t('sshUnsavedCancel');
    const discardBtn = document.createElement('button');
    discardBtn.className = 'ssh-btn ssh-btn-danger ssh-btn-sm';
    discardBtn.textContent = t('sshUnsavedDiscard');

    cancelBtn.onclick = () => {
      confirmBar.remove();
      confirmOpen = false;
      if (previousFocus instanceof HTMLElement && modal.contains(previousFocus)) previousFocus.focus();
    };
    discardBtn.onclick = () => { confirmBar.remove(); confirmOpen = false; closeSSHModal(); };

    confirmBar.appendChild(msgSpan);
    confirmBar.appendChild(cancelBtn);
    confirmBar.appendChild(discardBtn);
    modal.appendChild(confirmBar);
    cancelBtn.focus();
  };

  const closeBtn = document.createElement('button');
  closeBtn.className = 'ssh-modal-close';
  closeBtn.innerHTML = uiIcon('x', 13);
  closeBtn.title = t('windowClose');
  closeBtn.onclick = guardedClose;
  header.appendChild(closeBtn);

  modal.appendChild(header);
  modal.appendChild(body);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  formEl.querySelector('input')?.focus({ preventScroll: true });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) guardedClose();
  });
  overlay.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Tab') {
      const scope = modal.querySelector('.ssh-confirm-bar') ?? modal;
      const stops = Array.from(scope.querySelectorAll<HTMLElement>('button, input, select, summary'))
        .filter(el => !el.matches(':disabled') && el.getClientRects().length);
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (first && (document.activeElement === modal || document.activeElement === (e.shiftKey ? first : last))) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
      return;
    }
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (confirmOpen) modal.querySelector<HTMLButtonElement>('.ssh-confirm-bar .ssh-btn-secondary')?.click();
    else guardedClose();
  });
}

// ─── Home view delegated to home-dashboard.ts ───
export { createSSHHomeView, updateSSHHomeView } from './home-dashboard';
