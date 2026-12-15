/**
 * server-info-panel.ts — Standalone, left-docked server info panel.
 *
 * The server info used to live inside the file drawer's sidebar. It is now its
 * own panel so:
 *   - the drawer is purely files + processes, and
 *   - it can take turns with the connection list in the left dock.
 *
 * It is one of the left-dock panels (see dock-panel.ts): it mounts as the
 * leftmost child of #main-content, pushes the terminal aside rather than
 * covering it, and shares the dock with the connection list and the file
 * sidebar — opening one closes the others.
 *
 * Data path: the session's FileManager (already owned by DrawerManager) speaks
 * the same MsgServerInfo channel the drawer used, so sysinfo arrives over the
 * existing connection — no second session, no extra socket. Responses land in
 * DrawerManager, which stores them on the instance and re-renders into whichever
 * container is registered here (drawer-system-info.ts).
 */
import { healthSnapshot, freshSample } from './server-health';
import { intervals, monitorFor } from './server-monitor';
import { getLanguage, t } from './i18n';
import { TerminalRegistry } from './terminal';
import { TabManager } from './tabs';
import { DrawerManager } from './drawer';
import { renderSysInfo, registerSysInfoContainer, unregisterSysInfoContainer } from './drawer-system-info';
import { attachDockResizer, createDockHeader, loadDockWidth, mountInDock } from './dock-panel';
import { escapeHtml } from './status-bar';
import { supportsServerMonitor, isHomeView, isGalleryView } from './app-state';

/** Matches the compact breakpoint in drawer-system-info.ts. */
const COMPACT_BREAKPOINT = 104;
const SYSINFO_INTERVAL_MS = 5000;
/**
 * The process box is a list, not a gauge: CPU, memory and network are worth
 * watching every few seconds, a top-30 `ps` snapshot is not. Every `processes`
 * request is a full `/proc` scan on the remote host, so it goes out on every
 * Nth tick instead — plus immediately whenever the panel is asked for fresh
 * context (session switched, window back in the foreground).
 */
const PROCESS_INTERVAL_MS = 30000;
const PROCESS_EVERY_TICKS = PROCESS_INTERVAL_MS / SYSINFO_INTERVAL_MS;

/**
 * Server info needs a real remote exec channel, which only a plain SSH session
 * has:
 *   - a local session has no remote side at all;
 *   - a JumpServer session is an SSH connection too, but to Koko, and Koko
 *     never granted us an exec channel — its file browser works over a
 *     multiplexed SFTP subsystem on the authenticated terminal connection
 *     instead (see UPDATE.md, "JumpServer SFTP 无法初始化").
 *
 * `executorType` is resolved once per session by DrawerManager.create(), so this
 * is the same field the drawer and the file manager run on. The toolbar renders
 * its entry from this function as well — one predicate, one place to change.
 */
export function hasRemoteServerInfo(sessionId: string | null): boolean {
  if (!sessionId) return false;
  return DrawerManager.getInstance(sessionId)?.executorType === 'ssh';
}

class ServerInfoPanelClass {
  private panel: HTMLDivElement | null = null;
  private bodyEl: HTMLDivElement | null = null;
  private infoEl: HTMLDivElement | null = null;
  private sessionId: string | null = null;
  private compact = false;
  private _open = false;
  /** The dock's open state belongs to a tab, not to the whole window. */
  private openTabs = new Set<string>();
  private timer: number | null = null;
  /** Ticks since the process list was last asked for — see PROCESS_EVERY_TICKS. */
  private processTick = 0;
  private controls?: HTMLDivElement;
  private paused = false;
  private interval = SYSINFO_INTERVAL_MS;
  private clock?: number;

  private buildControls(): HTMLDivElement {
    const zh = getLanguage() === 'zh';
    const bar = document.createElement('div');
    bar.className = 'si-controls';
    const saved = Number(localStorage.getItem('server-monitor.interval'));
    if (intervals.includes(saved)) this.interval = saved;
    bar.innerHTML = `<select aria-label="${zh ? '刷新间隔' : 'Refresh interval'}">
      ${intervals.map(ms => `<option value="${ms}">${ms / 1000}s</option>`).join('')}
    </select><button class="pause"></button><button class="refresh">${zh ? '刷新' : 'Refresh'}</button><button class="health">${zh ? 'AI 健康分析' : 'AI health'}</button><small></small>`;
    const select = bar.querySelector('select')!;
    select.value = String(this.interval);
    select.onchange = () => {
      this.interval = Number(select.value);
      localStorage.setItem('server-monitor.interval', select.value);
      this.stopPolling();
      if (this.canPoll()) this.startPolling();
    };
    const pause = bar.querySelector<HTMLButtonElement>('.pause')!;
    pause.textContent = zh ? '暂停' : 'Pause';
    pause.onclick = () => {
      this.paused = !this.paused;
      pause.textContent = this.paused ? (zh ? '继续' : 'Resume') : (zh ? '暂停' : 'Pause');
      if (!this.paused) this.requestSysInfo(true);
      this.updateStatus();
    };
    bar.querySelector<HTMLButtonElement>('.refresh')!.onclick = () => {
      if (this.canPoll() && this.sessionId) this.pollMonitor(this.sessionId, true);
    };
    const health = bar.querySelector<HTMLButtonElement>('.health')!;
    health.disabled = true;
    health.onclick = async () => {
      const sid = this.sessionId;
      if (!sid) return;
      const instance = DrawerManager.getInstance(sid);
      if (!instance || !freshSample(instance.prevNetTimestamp, this.interval)) return;
      const snapshot = healthSnapshot(instance, monitorFor(instance));
      const { AICapsuleManager } = await import('./ai-capsule');
      const valid = () => this.sessionId === sid && TabManager.getActiveSessionId() === sid
        && DrawerManager.getInstance(sid) === instance && !!DrawerManager.getFileManager(sid)?.serverInfoConnected;
      if (!AICapsuleManager.previewServerHealth(sid, snapshot, valid)) {
        const { showToast } = await import('./notify');
        showToast({ title: zh ? '无法分析' : 'Analysis unavailable', body: zh ? '请核对当前主机和 AI 对话。' : 'Check the active host and AI conversation.' });
      }
    };
    return bar;
  }

  private updateStatus(): void {
    if (!this.controls || !this.sessionId) return;
    const zh = getLanguage() === 'zh';
    const stamp = DrawerManager.getInstance(this.sessionId)?.prevNetTimestamp;
    const online = DrawerManager.getFileManager(this.sessionId)?.serverInfoConnected;
    const stale = stamp && !freshSample(stamp, this.interval);
    this.controls.querySelector<HTMLButtonElement>('.health')!.disabled = !online || !stamp || !!stale;
    const status = this.controls.querySelector('small')!;
    const label = !online ? (zh ? '已断开' : 'Offline') : this.paused ? (zh ? '已暂停' : 'Paused')
      : stale ? (zh ? '数据过期' : 'Stale') : stamp ? (zh ? '更新于' : 'Updated') : (zh ? '等待数据' : 'Waiting');
    status.classList.toggle('warn', !online || !!stale);
    status.textContent = label + (stamp ? ' ' + new Date(stamp).toLocaleTimeString() : '');
  }

  /** User intent for the currently active tab. */
  isOpen(): boolean {
    const tabId = TabManager.activeTabId;
    return tabId !== null && this.openTabs.has(tabId);
  }

  toggle(): void {
    if (this.isOpen()) this.close();
    else this.open();
  }

  open(): void {
    const tabId = TabManager.activeTabId;
    if (!tabId) return;
    if (!this.panel) this.build();
    const panel = this.panel!;
    if (!mountInDock(panel)) return;

    panel.style.width = `${loadDockWidth()}px`;
    panel.style.display = '';
    this.openTabs.add(tabId);
    this._open = true;

    // Single left dock: the file sidebar (sidebar mode) has to give way.
    void import('./file-manager-toggle').then((m) => {
      if (TabManager.activeTabId === tabId && this.isOpen()) m.closeFileSidebarForDockSwap();
    });

    const previous = this.sessionId;
    this.syncToActiveSession();
    if (previous === this.sessionId) this.requestSysInfo(true);
    TerminalRegistry.resizeAll();
    this.renderToolbar();
  }

  close(): void {
    const tabId = TabManager.activeTabId;
    if (tabId) this.openTabs.delete(tabId);
    this._open = false;
    this.stopPolling();
    this.releaseContainer();
    const panel = this.panel;
    if (panel) { panel.style.display = 'none'; panel.style.width = ''; }
    TerminalRegistry.resizeAll();
    this.renderToolbar();
  }

  /**
   * Follow the active tab's session. Called from activateTab / showHomeView /
   * showGalleryView, so the panel always describes the terminal the user is
   * looking at.
   */
  syncToActiveSession(): void {
    // Closed tabs must not leave their saved dock state behind indefinitely.
    for (const openTabId of this.openTabs) {
      if (!TabManager.tabs.some((tab) => tab.id === openTabId)) this.openTabs.delete(openTabId);
    }
    const tabId = TabManager.activeTabId;
    const shouldOpen = tabId !== null && this.openTabs.has(tabId);
    if (!shouldOpen) {
      this._open = false;
      this.stopPolling();
      this.releaseContainer();
      this.sessionId = null;
      this.infoEl = null;
      if (this.panel && this.panel.style.display !== 'none') {
        this.panel.style.display = 'none';
        TerminalRegistry.resizeAll();
      }
      return;
    }
    this._open = true;
    const sessionId = TabManager.getActiveSessionId() ?? null;
    const changed = sessionId !== this.sessionId;
    if (changed) {
      this.releaseContainer();
      this.sessionId = sessionId;
      this.infoEl = null;
      this.compact = false;
    }
    // Home / gallery display no session even though the SSH tab that owns one is
    // still open — leaving the home view only hides the terminal, it never closes
    // the tab, so the active session (and hasRemoteServerInfo) is still there and
    // the panel stayed on screen above the dashboard. Both views belong to the
    // "nothing to describe" case below.
    if (isHomeView || isGalleryView || !sessionId || !hasRemoteServerInfo(sessionId)) {
      // Nothing to describe: home/gallery has no session at all, and local /
      // JumpServer sessions have no remote exec channel to describe. Keep this
      // tab's open state so its panel returns when this tab is shown again.
      this.stopPolling();
      if (this.panel) this.panel.style.display = 'none';
      TerminalRegistry.resizeAll();
      return;
    }
    if (this.panel && this.panel.style.display === 'none') {
      this.panel.style.display = '';
        TerminalRegistry.resizeAll();
    }
    // A tab can have its file sidebar open while this tab's server-info dock
    // was hidden. Reclaim the single left dock when switching back.
    if (changed) {
      void import('./file-manager-toggle').then((m) => {
        if (this.isOpen()) m.closeFileSidebarForDockSwap();
      });
    }
    // Unconditional on purpose: startPolling() is a no-op while the timer is
    // already running, and calling it only on `changed` left the timer stopped
    // after a close()/open() cycle — same session, so `changed` is false, but
    // close() had already cleared the interval and the panel froze on stale data.
    // canPoll() still gates it: this path also runs for a background window, and
    // a timer started there would poll with nothing visible at all.
    if (this.canPoll()) this.startPolling();
    // Another session means different data behind every row, and the process
    // list is polled slowly now — waiting for its next turn would show the
    // previous session's processes (or nothing) for up to 30s.
    if (changed) this.requestSysInfo(true);
    this.render();
  }

  /** Re-render after a connection-info update (host/user change). */
  private onConnUpdated = (event: Event): void => {
    const detail = (event as CustomEvent<{ sessionId?: string }>).detail;
    if (!detail?.sessionId || detail.sessionId !== this.sessionId) return;
    this.infoEl = null; // force a rebuild so the new host/user is used
    this.render();
  };

  // ── Rendering ──

  private render(): void {
    if (!this.bodyEl) return;
    const sessionId = this.sessionId;
    if (!sessionId) return;

    const instance = DrawerManager.getInstance(sessionId);
    if (!instance || instance.executorType !== 'ssh') {
      // Not an SSH session: syncToActiveSession() already hid the panel and the
      // toolbar has no entry for it. Clear whatever is left instead of rendering
      // a message into a hidden panel — this also drops stale numbers if the
      // session ever changes type under us.
      this.releaseContainer();
      this.infoEl = null;
      this.bodyEl.innerHTML = '';
      return;
    }

    if (!this.infoEl || this.infoEl.id !== `server-info-${sessionId}`) {
      this.bodyEl.innerHTML = '';
      const infoEl = document.createElement('div');
      infoEl.className = 'server-info';
      infoEl.id = `server-info-${sessionId}`;
      this.bodyEl.appendChild(infoEl);
      this.infoEl = infoEl;
    }

    this.updateStatus();
    if (this.controls && this.infoEl.querySelector(".si-monitor") && !this.compact) return;
    const info = DrawerManager.getServerInfo(sessionId);
    this.infoEl.innerHTML = `${this.connBlock(info)}`
      + (instance.sysInfo ? '' : `<div class="server-info-loading">${t('serverInfoLoading')}</div>`);

    registerSysInfoContainer(sessionId, this.bodyEl);
    if (instance.sysInfo) renderSysInfo(instance);
  }

  /** `user@host[:port]` — the first line of the panel. */
  private connBlock(info: { host: string; username: string; port: number } | null): string {
    if (!info) return '';
    const host = `${info.host}${info.port && info.port !== 22 ? ':' + info.port : ''}`;
    const who = info.username ? `${info.username}@${host}` : host;
    return `<div class="server-info-conn server-info-value">${escapeHtml(who)}</div>`;
  }

  private releaseContainer(): void {
    if (this.sessionId) unregisterSysInfoContainer(this.sessionId);
  }

  // ── sysinfo polling ──

  private pollMonitor(sessionId: string, forceProcesses: boolean): void {
    const fileManager = DrawerManager.getFileManager(sessionId);
    const instance = DrawerManager.getInstance(sessionId);
    if (!instance || !fileManager?.serverInfoConnected) return;
    const monitor = monitorFor(instance);
    if (monitor.request('sysinfo')) fileManager.requestServerInfo('sysinfo');
    if ((forceProcesses || Date.now() - monitor.processesAt >= PROCESS_INTERVAL_MS - 250)
        && monitor.request('processes')) fileManager.requestServerInfo('processes');
  }

  private startPolling(): void {
    if (this.timer !== null) return;
    if (this.controls) this.clock = window.setInterval(() => this.updateStatus(), 1000);
    this.timer = window.setInterval(() => this.requestSysInfo(), this.interval);
  }

  private stopPolling(): void {
    clearInterval(this.clock);
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Is there anything on screen that a poll could update?
   *
   * One gate for every path that can (re)start the timer. The check used to live
   * only in `syncToActiveSession()`, which is enough to *stop* polling but not to
   * keep it stopped: the resume signals (focus, visibility, any click) asked
   * `_open` only, and `_open` stays true while the home / gallery view has the
   * dock hidden. Clicking anywhere on the dashboard therefore restarted two SSH
   * commands per tick for a panel that was `display: none` — "nothing visible
   * means nothing to poll" held for the path that hid the panel, and not for the
   * ones that could bring it back.
   */
  private canPoll(): boolean {
    if (!this._open) return false;
    if (document.hidden) return false;
    // Home / gallery display no session even though the SSH tab behind them is
    // still open (see syncToActiveSession) — nothing of it is on screen.
    if (isHomeView || isGalleryView) return false;
    if (this.panel && this.panel.style.display === 'none') return false;
    // Also covers a null session, and a local / JumpServer one: no remote exec
    // channel means nothing to ask.
    return hasRemoteServerInfo(this.sessionId);
  }

  private requestSysInfo(forceProcesses = false): void {
    if (this.paused) return;
    // Gated here as well as at the timer: open() and a session switch each fire a
    // request directly, so "nothing is on screen" has to hold for every caller —
    // not only for the path that remembered to stop the timer.
    if (!this.canPoll()) return;
    const sessionId = this.sessionId;
    // canPoll() already ruled a null session out; this is for the type.
    if (!sessionId) return;
    const fileManager = DrawerManager.getFileManager(sessionId);
    // sysinfo is the gauge and goes out every tick. The process box lives in
    // this panel too, but nothing else polls it — so it still rides the same
    // tick, just far more rarely.
    if (this.controls) return this.pollMonitor(sessionId, forceProcesses);
    fileManager?.requestServerInfo('sysinfo');
    const due = forceProcesses || this.processTick % PROCESS_EVERY_TICKS === 0;
    this.processTick++;
    if (due) fileManager?.requestServerInfo('processes');
  }

  /**
   * Nothing on screen means nothing to poll. The panel used to ignore that:
   * minimised, or with another app in front, it kept sending two SSH commands
   * every 5s for numbers nobody could see.
   *
   * The resume side deliberately does not re-ask "is the window focused?" — it
   * is driven by three independent signals (focus, visibility, any click), so
   * one missed or misreported event cannot leave the panel frozen forever.
   * `canPoll()` still reads `document.hidden`, which is the flag
   * `onHiddenChange` itself reacts to, so the two cannot disagree for long.
   */
  private onHiddenChange = (): void => {
    if (document.hidden) this.stopPolling();
    else this.resumePolling();
  };

  private onWindowBlur = (): void => {
    this.stopPolling();
  };

  private resumePolling = (): void => {
    // Not just `_open`: the signals below also fire while the dock is hidden
    // behind the home / gallery view (or its own close button), and a timer
    // restarted there polls for numbers nobody can see until the visibility
    // change that hid it fires again — which it will not, because the panel was
    // hidden by a view switch, not by the window.
    if (!this.canPoll()) return;
    // startPolling() no-ops while the timer runs, so of the signals that arrive
    // together only the first one triggers the catch-up request.
    const wasStopped = this.timer === null;
    this.startPolling();
    if (wasStopped) this.requestSysInfo(true);
  };

  /** Compact/expanded layout follows the panel's own width. */
  private syncCompactLayout(): void {
    if (!this.bodyEl) return;
    const isCompact = this.bodyEl.offsetWidth < COMPACT_BREAKPOINT;
    if (isCompact === this.compact) return;
    this.compact = isCompact;
    this.render();
  }

  // ── DOM ──

  private renderToolbar(): void {
    void import('./toolbar').then(({ renderToolbarActions }) => renderToolbarActions());
  }

  private build(): void {
    const panel = document.createElement('div');
    panel.className = 'dock-panel server-info-panel';
    panel.id = 'server-info-panel';

    const header = createDockHeader(t('serverInfoToggle'), t('serverInfoPanelClose'), () => this.close());
    panel.appendChild(header);
    if (supportsServerMonitor) panel.appendChild(this.controls = this.buildControls());

    const body = document.createElement('div');
    body.className = 'server-info-panel-body';
    panel.appendChild(body);
    this.bodyEl = body;

    attachDockResizer(panel, () => this.syncCompactLayout());

    window.addEventListener('meterm-server-conn-updated', this.onConnUpdated);

    // Polling is paused whenever there is nothing on screen to update; these are
    // the signals that say it is back (see resumePolling). Handler identities are
    // stable, so registering the same one twice would still be a no-op.
    document.addEventListener('visibilitychange', this.onHiddenChange);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('focus', this.resumePolling);
    document.addEventListener('pointerdown', this.resumePolling, true);

    this.panel = panel;
  }
}

export const ServerInfoPanel = new ServerInfoPanelClass();
