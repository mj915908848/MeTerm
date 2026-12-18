import { invoke } from '@tauri-apps/api/core';
import { TerminalRegistry, type SessionStatus } from './terminal';
import { t } from './i18n';
import { DrawerManager } from './drawer';

type SessionCreateResponse = {
  id: string;
  created_at: string;
  state: string;
};

export interface Tab {
  id: string;                // unique tab ID (no longer equals sessionId)
  sessionId: string;
  title: string;
  status: SessionStatus;
}

let tabIdCounter = 0;

function generateTabId(): string {
  tabIdCounter += 1;
  return `tab-${Date.now().toString(36)}-${tabIdCounter}`;
}

class TabManagerClass {
  tabs: Tab[] = [];
  activeTabId: string | null = null;
  // Bound at startup to keep UI teardown dependencies out of the tab model.
  private releaseSession!: (id: string) => void;
  setSessionRelease(release: (id: string) => void): void {
    this.releaseSession = release;
  }

  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  private focusedOwner(tabId: string, sessionId: string): Tab | undefined {
    return this.tabs.find(tab => tab.id === tabId && tab.sessionId === sessionId);
  }

  updateStatus(tabId: string, sessionId: string, status: SessionStatus): void {
    const tab = this.focusedOwner(tabId, sessionId);
    if (!tab) return;
    tab.status = status;
    this.notify();
  }

  updateTitle(tabId: string, sessionId: string, title: string): void {
    const tab = this.focusedOwner(tabId, sessionId);
    if (!tab) return;
    tab.title = title || tab.title;
    this.notify();
  }

  addPendingTab(kind: 'ssh', title: string): Tab {
    const id = generateTabId();
    const tab: Tab = {
      id, title, status: 'connecting',
      sessionId: `pending-${id}`,
    };
    this.tabs.push(tab);
    this.activeTabId = id;
    this.notify();
    return tab;
  }

  async addTab(port: number, token: string, shell?: string, cwd?: string): Promise<void> {
    const raw = await invoke<string>('create_session', { shell: shell || null, cwd: cwd || null });
    let parsed: SessionCreateResponse;
    try {
      parsed = JSON.parse(raw) as SessionCreateResponse;
    } catch {
      throw new Error(`Failed to parse session response: ${raw}`);
    }
    const sessionId = parsed.id;
    const tabId = generateTabId();

    // Use shell name as initial tab title when a specific shell is provided
    const shellName = shell ? shell.split('/').pop() || shell : '';
    const initialTitle = shellName || `${t('responseSession')} ${this.tabs.length + 1}`;

    const tab: Tab = {
      id: tabId,
      sessionId,
      title: initialTitle,
      status: 'connecting',
    };

    this.tabs.push(tab);
    this.activeTabId = tabId;

    TerminalRegistry.create(
      sessionId,
      port,
      token,
      (status) => {
        this.updateStatus(tabId, sessionId, status);
      },
      (title) => {
        this.updateTitle(tabId, sessionId, title);
      },
    );

    this.notify();
  }

  /// 为服务端已存在的会话开标签并连接(远端[手机]创建的会话自动出现在桌面;
  /// 不 POST create_session)。attach 后本端成为 loopback 客户端,其他窗口的
  /// 发现 poller 据 has_local_client 跳过,不会重复开标签。
  addTabForSession(sessionId: string, port: number, token: string, title?: string, executorType?: string, sshInfo?: { host: string; username: string; port: number }): void {
    const tabId = generateTabId();
    const tab: Tab = {
      id: tabId,
      sessionId,
      title: title || `${t('responseSession')} ${this.tabs.length + 1}`,
      status: 'connecting',
    };
    this.tabs.push(tab);
    // 手机端建的会话与桌面自建会话一样需要一个 Drawer 实例,否则工具栏"文件管理"按钮
    // (依赖 DrawerManager.has(activeSessionId))永远不出现。create 幂等,executorType
    // 决定文件浏览走 SSH 远端还是本地(缺省 local);ssh 会话必须传 'ssh' 才能浏览远端文件系统。
    DrawerManager.create(sessionId, executorType || 'local');
    // SSH 会话回填连接信息(host/user/port):手机建的会话桌面本地没有配置,由服务端
    // /api/sessions 带来。必须在 TerminalRegistry.create(触发 WS onopen → setWebSocket)
    // 之前设,否则 serverConnectionInfo 仍为 null,SSH 会话初始路径会用错('/' 而非 '.')。
    if (sshInfo?.host) {
      DrawerManager.updateServerInfo(sessionId, sshInfo);
    }
    // 不抢焦点:用户可能正在别的标签工作,远端会话静默入列
    if (!this.activeTabId) this.activeTabId = tabId;
    TerminalRegistry.create(
      sessionId,
      port,
      token,
      (status) => { this.updateStatus(tabId, sessionId, status); },
      (title2) => { this.updateTitle(tabId, sessionId, title2); },
    );
    this.notify();
  }

  activate(tabId: string): void {
    this.activeTabId = tabId;
    this.notify();
  }

  insertTab(tab: Tab, index?: number): void {
    if (index !== undefined && index >= 0 && index <= this.tabs.length) {
      this.tabs.splice(index, 0, tab);
    } else {
      this.tabs.push(tab);
    }
    this.activeTabId = tab.id;
    this.notify();
  }

  removeTabWithoutDestroy(tabId: string): Tab | null {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return null;
    this.tabs = this.tabs.filter((t) => t.id !== tabId);
    if (this.activeTabId === tabId) {
      this.activeTabId = this.tabs.length > 0 ? this.tabs[this.tabs.length - 1].id : null;
    }
    this.notify();
    return tab;
  }

  reorderTab(fromIndex: number, toIndex: number): void {
    if (fromIndex < 0 || fromIndex >= this.tabs.length) return;
    if (toIndex < 0 || toIndex >= this.tabs.length) return;
    if (fromIndex === toIndex) return;
    const [tab] = this.tabs.splice(fromIndex, 1);
    this.tabs.splice(toIndex, 0, tab);
    this.notify();
  }

  async closeTab(tabId: string): Promise<void> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;

    this.releaseSession(tab.sessionId);

    this.tabs = this.tabs.filter((t) => t.id !== tabId);

    if (this.activeTabId === tabId) {
      this.activeTabId = this.tabs.length > 0 ? this.tabs[this.tabs.length - 1].id : null;
    }

    this.notify();
  }

  /**
   * Get the focused session ID for the active tab.
   */
  getActiveSessionId(): string | null {
    if (!this.activeTabId) return null;
    const tab = this.tabs.find((t) => t.id === this.activeTabId);
    if (!tab) return null;
    return tab.sessionId;
  }

  /**
   * Get the active tab object.
   */
  getActiveTab(): Tab | null {
    if (!this.activeTabId) return null;
    return this.tabs.find((t) => t.id === this.activeTabId) || null;
  }

  findTabBySessionId(sessionId: string): Tab | null {
    return this.tabs.find(tab => tab.sessionId === sessionId) ?? null;
  }

  // Existing AI run records use target number 1 for the sole session.
  locateSession(sessionId: string) {
    const tab = this.findTabBySessionId(sessionId);
    return tab ? { tab, paneNumber: 1 } : null;
  }
}

export const TabManager = new TabManagerClass();
