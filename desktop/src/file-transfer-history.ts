// 传输历史管理模块（存储/加载/渲染/虚拟滚动/暂停继续取消）

import { escapeHtml } from './status-bar';
import { formatSize, formatSpeed, formatElapsed } from './file-utils';
import { t, getLanguage } from './i18n';
import { TransferStore, TRANSFER_STORAGE_KEY, HEARTBEAT_MS, isActiveTransfer } from './file-transfer-store';

/** 传输记录类型 */
export interface TransferRecord {
  id: string;
  type: 'upload' | 'download';
  filename: string;
  path: string;
  size: number;
  progress: number;
  status: 'pending' | 'inprogress' | 'completed' | 'failed' | 'paused' | 'cancelled';
  timestamp: number;
  error?: string;
  savePath?: string;
  /** Bytes received for an archive with no known total. */
  bundleBytes?: number;
  startTime?: number;
  endTime?: number;
  /** Server label (e.g. "user@host" or "local") for display and search */
  serverLabel?: string;
  /** Last save while active; a stale one elsewhere means its window is gone. */
  heartbeat?: number;
}

/** 传输控制委托：由 FileManager 实现 */
export interface TransferControlDelegate {
  pauseUpload(id: string): void;
  resumeUpload(id: string): void;
  cancelUpload(id: string): void;
  pauseDownload(id: string): void;
  resumeDownload(id: string): void;
  cancelDownload(id: string): void;
  revealInFileManager(savePath: string): Promise<void>;
}

let sharedStore: TransferStore | null = null;

/** One store per window, shared by every session's manager. */
function transferStore(): TransferStore {
  if (!sharedStore) {
    const store = new TransferStore(localStorage, () => t('transferInterrupted'));
    // Another window saved: re-read on the next render.
    window.addEventListener('storage', (event) => {
      if (event.key === TRANSFER_STORAGE_KEY || event.key === null) store.invalidate();
    });
    sharedStore = store;
  }
  return sharedStore;
}

/** Status labels shared with the file sidebar's transfer list. */
export function transferStatusText(status: TransferRecord['status']): string {
  const keys = {
    pending: 'transferStatusPending', inprogress: 'transferStatusInProgress', completed: 'transferStatusCompleted',
    failed: 'transferStatusFailed', paused: 'transferStatusPaused', cancelled: 'transferStatusCancelled',
  } as const;
  return keys[status] ? t(keys[status]) : status;
}

export class TransferHistoryManager {
  private sessionId: string;
  /** Server label for new records (e.g. "user@host:22" or "local") */
  serverLabel: string = 'local';
  private get transferHistory(): TransferRecord[] { return transferStore().list(); }
  private lastHeartbeatSave = 0;
  private speedTracker: Map<string, { lastBytes: number; lastTime: number; speed: number }> = new Map();
  private delegate: TransferControlDelegate | null = null;

  // 筛选状态
  private filterType: 'upload' | 'download' | null = null;
  private filterStatus: 'active' | 'completed' | 'failed' | null = null;
  private searchQuery: string = '';

  // 虚拟滚动
  private static readonly ITEM_HEIGHT = 95;
  private static readonly VIRTUAL_BUFFER = 5;
  private virtualScrollBound = false;
  private lastVirtualRange: { start: number; end: number } | null = null;
  private transferDelegationBound = new WeakSet<HTMLElement>();

  constructor(sessionId: string, private readonly queueChanged?: () => void) {
    this.sessionId = sessionId;
  }

  setDelegate(delegate: TransferControlDelegate): void {
    this.delegate = delegate;
  }

  /** 获取当前筛选后的记录列表 */
  private getFilteredHistory(): TransferRecord[] {
    let list = this.transferHistory;
    if (this.filterType) {
      list = list.filter(r => r.type === this.filterType);
    }
    if (this.filterStatus) {
      list = list.filter(r => {
        if (this.filterStatus === 'active') return r.status === 'inprogress' || r.status === 'paused' || r.status === 'pending';
        if (this.filterStatus === 'completed') return r.status === 'completed';
        if (this.filterStatus === 'failed') return r.status === 'failed' || r.status === 'cancelled';
        return true;
      });
    }
    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      list = list.filter(r => r.filename.toLowerCase().includes(q) || r.path.toLowerCase().includes(q) || (r.serverLabel && r.serverLabel.toLowerCase().includes(q)));
    }
    return list;
  }

  /** 设置类型筛选并刷新 */
  setFilter(type: 'upload' | 'download' | null): void {
    this.filterType = type;
    this.lastVirtualRange = null;
    this.renderTransferHistory();
  }

  getFilter(): 'upload' | 'download' | null {
    return this.filterType;
  }

  /** 设置状态筛选并刷新 */
  setStatusFilter(status: 'active' | 'completed' | 'failed' | null): void {
    this.filterStatus = status;
    this.lastVirtualRange = null;
    this.renderTransferHistory();
  }

  getStatusFilter(): 'active' | 'completed' | 'failed' | null {
    return this.filterStatus;
  }

  /** 设置搜索关键词并刷新 */
  setSearchQuery(query: string): void {
    this.searchQuery = query;
    this.lastVirtualRange = null;
    this.renderTransferHistory();
  }

  private saveTransferHistory(): void {
    transferStore().save();
  }

  refreshHeartbeat(): void {
    if (Date.now() - this.lastHeartbeatSave >= HEARTBEAT_MS) {
      this.lastHeartbeatSave = Date.now();
      this.saveTransferHistory();
    }
  }

  clearTransferHistory(): void {
    // 有筛选时只清空当前筛选结果；任何时候都保留活跃记录
    const hasFilter = this.filterType || this.filterStatus || this.searchQuery;
    const scope = hasFilter ? this.getFilteredHistory() : this.transferHistory;
    transferStore().remove(scope.filter(r => !isActiveTransfer(r)).map(r => r.id));
    this.queueChanged?.();
    this.lastVirtualRange = null;
    this.renderTransferHistory();
  }

  addTransferRecord(type: 'upload' | 'download', filename: string, path: string, size: number, savePath?: string): string {
    return this.addTransferRecords([{ type, filename, path, size, savePath }])[0];
  }

  addTransferRecords(items: Pick<TransferRecord, 'type' | 'filename' | 'path' | 'size' | 'savePath'>[]): string[] {
    const records: TransferRecord[] = items.map(item => ({
      ...item,
      id: `${item.type}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
      progress: 0,
      status: 'pending',
      timestamp: Date.now(),
      serverLabel: this.serverLabel,
    }));
    transferStore().addMany(records);
    // Register the whole batch before repainting either transfer panel.
    const ids = records.map(r => r.id);
    if (records.length) {
      this.queueChanged?.();
      const container = document.getElementById(`transfer-history-${this.sessionId}`);
      if (container && container.style.display !== 'none') this.renderTransferHistory();
      document.dispatchEvent(new CustomEvent('status-bar-transfer', {
        detail: { sessionId: this.sessionId, id: ids[0], type: records[0].type, progress: 0, status: 'pending', pending: records.map(({ id, type }) => ({ id, type })) },
      }));
    }
    return ids;
  }

  updateTransferProgress(id: string, progress: number, status: TransferRecord['status'], error?: string): void {
    // Only this window's records are live objects; a copy of another window's would not persist.
    if (!transferStore().isOwned(id)) return;
    const record = transferStore().find(id);
    if (record) {
      const statusChanged = record.status !== status;
      if (statusChanged) this.queueChanged?.();
      record.progress = progress;
      record.status = status;
      if (error) {
        record.error = error;
      }

      if (statusChanged) {
        if (status === 'inprogress' && !record.startTime) {
          record.startTime = Date.now();
        }
        if (status === 'completed' || status === 'failed' || status === 'cancelled') {
          record.endTime = Date.now();
          this.speedTracker.delete(id);
        }
        if (status === 'paused') {
          // 暂停时保留 tracker（不删除），恢复后能更快重算速度
          const tracker = this.speedTracker.get(id);
          if (tracker) tracker.speed = 0;
        }
      }

      if (status === 'inprogress' && record.size > 0) {
        const now = Date.now();
        const currentBytes = Math.round(record.size * progress / 100);
        const tracker = this.speedTracker.get(id);
        if (tracker) {
          const dt = (now - tracker.lastTime) / 1000;
          if (dt >= 0.2) {
            const db = currentBytes - tracker.lastBytes;
            if (db > 0) {
              const instantSpeed = db / dt;
              tracker.speed = tracker.speed > 0
                ? tracker.speed * 0.75 + instantSpeed * 0.25
                : instantSpeed;
              tracker.lastBytes = currentBytes;
              tracker.lastTime = now;
            } else if (dt >= 1) {
              // Gradually decay displayed speed during short gaps instead of
              // snapping between burst peak and zero.
              tracker.speed *= 0.7;
              tracker.lastTime = now;
            }
            // Otherwise keep previous speed (avoids flicker during short gaps)
          }
        } else {
          this.speedTracker.set(id, { lastBytes: currentBytes, lastTime: now, speed: 0 });
        }
      }

      // Status changes persist at once; a running transfer also refreshes its
      // heartbeat so other windows do not take it for an abandoned one.
      const now = Date.now();
      if (statusChanged || (isActiveTransfer(record) && now - this.lastHeartbeatSave >= HEARTBEAT_MS)) {
        this.lastHeartbeatSave = now;
        this.saveTransferHistory();
      }
      const historyContainer = document.getElementById(`transfer-history-${this.sessionId}`);
      if (historyContainer && historyContainer.style.display !== 'none') {
        if (statusChanged) {
          this.renderTransferHistory();
        } else {
          this.updateProgressInPlace(id, progress);
        }
      }
      document.dispatchEvent(new CustomEvent('status-bar-transfer', {
        detail: { sessionId: this.sessionId, id, type: record.type, progress, status }
      }));
    }
  }

  /** 重新初始化速度追踪器（恢复下载后调用） */
  resetSpeedTracker(id: string, currentBytes: number): void {
    this.speedTracker.set(id, { lastBytes: currentBytes, lastTime: Date.now(), speed: 0 });
  }

  deleteSpeedTracker(id: string): void {
    this.speedTracker.delete(id);
  }

  /** 更新传输记录的文件大小（下载首个 chunk 到达时调用） */
  updateTransferSize(id: string, size: number): void {
    const record = transferStore().find(id);
    if (record && record.size === 0 && size > 0) {
      record.size = size;
    }
  }

  findRecord(id: string): TransferRecord | undefined {
    return transferStore().find(id);
  }

  /** Get all records, optionally filtered */
  getRecords(typeFilter?: 'upload' | 'download' | null, statusFilter?: 'active' | 'completed' | 'failed' | null): TransferRecord[] {
    let list = this.transferHistory;
    if (typeFilter) list = list.filter(r => r.type === typeFilter);
    if (statusFilter) {
      list = list.filter(r => {
        if (statusFilter === 'active') return r.status === 'inprogress' || r.status === 'paused' || r.status === 'pending';
        if (statusFilter === 'completed') return r.status === 'completed';
        if (statusFilter === 'failed') return r.status === 'failed' || r.status === 'cancelled';
        return true;
      });
    }
    return list;
  }

  /** Get speed for a record */
  getSpeed(id: string): number {
    return this.speedTracker.get(id)?.speed ?? 0;
  }

  /** 删除单条传输记录（仅已完成/失败/取消的记录可删除） */
  deleteRecord(id: string): void {
    const record = transferStore().find(id);
    if (!record || isActiveTransfer(record)) return;
    this.speedTracker.delete(id);
    transferStore().remove([id]);
    this.queueChanged?.();
    this.lastVirtualRange = null;
    this.renderTransferHistory();
  }

  private updateProgressInPlace(id: string, progress: number): void {
    const historyList = document.getElementById(`history-list-${this.sessionId}`);
    if (!historyList) return;
    const item = historyList.querySelector(`[data-transfer-id="${id}"]`);
    if (!item) return;
    const fill = item.querySelector('.progress-fill') as HTMLElement | null;
    if (fill) fill.style.width = `${progress}%`;
    const text = item.querySelector('.progress-text');
    const record = this.transferHistory.find(r => r.id === id);
    if (text) text.textContent = record?.bundleBytes !== undefined ? formatSize(record.bundleBytes) : `${Math.round(progress)}%`;

    const tracker = this.speedTracker.get(id);
    let speedEl = item.querySelector('.transfer-speed') as HTMLElement | null;
    const speedStr = tracker ? formatSpeed(tracker.speed) : '';
    if (speedStr) {
      if (!speedEl) {
        speedEl = document.createElement('span');
        speedEl.className = 'transfer-speed';
        const footer = item.querySelector('.history-footer');
        const statusEl = footer?.querySelector('.status-indicator');
        if (footer && statusEl) footer.insertBefore(speedEl, statusEl.nextSibling);
      }
      if (speedEl) speedEl.textContent = speedStr;
    } else if (speedEl) {
      speedEl.textContent = '';
    }

    if (record?.startTime) {
      let elapsedEl = item.querySelector('.transfer-elapsed') as HTMLElement | null;
      if (!elapsedEl) {
        elapsedEl = document.createElement('span');
        elapsedEl.className = 'transfer-elapsed';
        const footer = item.querySelector('.history-footer');
        const afterEl = speedEl || footer?.querySelector('.status-indicator');
        if (footer && afterEl) footer.insertBefore(elapsedEl, afterEl.nextSibling);
      }
      if (elapsedEl) elapsedEl.textContent = formatElapsed(Date.now() - record.startTime);
    }
  }

  private renderTransferItem(record: TransferRecord): string {
    const typeIcon = record.type === 'upload' ? '↑' : '↓';
    const statusClass = record.status;
    const date = new Date(record.timestamp).toLocaleString(getLanguage() === 'zh' ? 'zh-CN' : 'en-US', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });

    const progressBar = record.bundleBytes !== undefined && (record.status === 'inprogress' || record.status === 'paused')
      ? `<span class="progress-text">${formatSize(record.bundleBytes)}</span>`
      : (record.status === 'inprogress' || record.status === 'paused')
      ? `<div class="progress-bar${record.status === 'paused' ? ' paused' : ''}">
           <div class="progress-fill${record.status === 'paused' ? ' paused' : ''}" style="width:${record.progress}%"></div>
         </div>
         <span class="progress-text">${Math.round(record.progress)}%</span>`
      : '';

    let actionButtons = '';
    if (record.status === 'inprogress') {
      actionButtons = `<div class="transfer-actions">
        <button class="transfer-btn pause-btn" data-id="${record.id}" title="${t('transferPause')}">⏸</button>
        <button class="transfer-btn cancel-btn" data-id="${record.id}" title="${t('transferCancel')}">✕</button>
      </div>`;
    } else if (record.status === 'paused') {
      actionButtons = `<div class="transfer-actions">
        <button class="transfer-btn resume-btn" data-id="${record.id}" title="${t('transferResume')}">▶</button>
        <button class="transfer-btn cancel-btn" data-id="${record.id}" title="${t('transferCancel')}">✕</button>
      </div>`;
    } else if (record.status === 'pending') {
      actionButtons = `<div class="transfer-actions">
        <button class="transfer-btn cancel-btn" data-id="${record.id}" title="${t('transferCancel')}">✕</button>
      </div>`;
    } else {
      // completed / failed / cancelled — 显示删除按钮
      actionButtons = `<div class="transfer-actions">
        <button class="transfer-btn delete-btn" data-id="${record.id}" title="${t('transferDeleteRecord')}">✕</button>
      </div>`;
    }

    let speedHtml = '';
    let elapsedHtml = '';
    if (record.status === 'inprogress') {
      const tracker = this.speedTracker.get(record.id);
      const speedStr = tracker ? formatSpeed(tracker.speed) : '';
      if (speedStr) speedHtml = `<span class="transfer-speed">${speedStr}</span>`;
      if (record.startTime) {
        elapsedHtml = `<span class="transfer-elapsed">${formatElapsed(Date.now() - record.startTime)}</span>`;
      }
    } else if (record.status === 'paused' && record.startTime) {
      elapsedHtml = `<span class="transfer-elapsed">${formatElapsed(Date.now() - record.startTime)}</span>`;
    } else if ((record.status === 'completed' || record.status === 'failed' || record.status === 'cancelled') && record.startTime) {
      const end = record.endTime || Date.now();
      elapsedHtml = `<span class="transfer-elapsed">${formatElapsed(end - record.startTime)}</span>`;
    }

    const localPathHtml = (record.type === 'download' && record.savePath && record.status === 'completed')
      ? `<span class="save-path clickable" data-save-path="${escapeHtml(record.savePath)}" title="${escapeHtml(t('transferRevealIn'))}: ${escapeHtml(record.savePath)}"><svg class="save-path-icon" width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M1 3.5A1.5 1.5 0 0 1 2.5 2h3.879a1.5 1.5 0 0 1 1.06.44L8.562 3.5H13.5A1.5 1.5 0 0 1 15 5v7.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 1 12.5v-9z" fill="currentColor"/></svg> ${escapeHtml(record.savePath)}</span>`
      : '';

    const errorMsg = record.error
      ? `<div class="error-message">${escapeHtml(record.error)}</div>`
      : '';

    const serverTag = record.serverLabel && record.serverLabel !== 'local'
      ? `<span class="server-label" title="${escapeHtml(record.serverLabel)}">${escapeHtml(record.serverLabel)}</span>`
      : '';

    return `
      <div class="history-item ${statusClass}" data-transfer-id="${record.id}">
        <div class="history-header">
          <span class="type-icon">${typeIcon}</span>
          <span class="filename">${escapeHtml(record.filename)}</span>
          <span class="file-size">${record.bundleBytes !== undefined && !record.size ? '—' : formatSize(record.size)}</span>
          ${actionButtons}
        </div>
        <div class="history-details">
          ${serverTag}<span class="file-path">${escapeHtml(record.path)}</span>
          <span class="transfer-time">${date}</span>
        </div>
        ${progressBar}
        <div class="history-footer">
          <span class="status-indicator ${statusClass}">${transferStatusText(record.status)}</span>
          ${speedHtml}${elapsedHtml}
          ${localPathHtml}
        </div>
        ${errorMsg}
      </div>
    `;
  }

  renderTransferHistory(): void {
    const historyList = document.getElementById(`history-list-${this.sessionId}`);
    if (!historyList) {
      console.warn('History container not found');
      return;
    }

    const filtered = this.getFilteredHistory();
    if (filtered.length === 0) {
      const emptyText = this.searchQuery || this.filterType || this.filterStatus
        ? t('transferNoMatch')
        : t('transferEmpty');
      historyList.innerHTML = `
        <div class="empty-history">
          <p>${emptyText}</p>
        </div>
      `;
      this.lastVirtualRange = null;
      return;
    }

    const scrollContainer = historyList.parentElement as HTMLElement;
    if (!scrollContainer) return;

    if (!this.virtualScrollBound) {
      this.virtualScrollBound = true;
      scrollContainer.addEventListener('scroll', () => this.updateVirtualSlice());
      this.ensureTransferDelegation(historyList);
    }

    this.lastVirtualRange = null;
    this.updateVirtualSlice();
  }

  private updateVirtualSlice(): void {
    const historyList = document.getElementById(`history-list-${this.sessionId}`);
    if (!historyList) return;
    const scrollContainer = historyList.parentElement as HTMLElement;
    if (!scrollContainer) return;

    const filtered = this.getFilteredHistory();
    const total = filtered.length;
    const itemH = TransferHistoryManager.ITEM_HEIGHT;
    const buffer = TransferHistoryManager.VIRTUAL_BUFFER;

    const scrollTop = scrollContainer.scrollTop;
    const viewHeight = scrollContainer.clientHeight;

    const startIdx = Math.max(0, Math.floor(scrollTop / itemH) - buffer);
    const endIdx = Math.min(total, Math.ceil((scrollTop + viewHeight) / itemH) + buffer);

    if (this.lastVirtualRange && this.lastVirtualRange.start === startIdx && this.lastVirtualRange.end === endIdx) {
      return;
    }
    this.lastVirtualRange = { start: startIdx, end: endIdx };

    const totalHeight = total * itemH;
    const topPad = startIdx * itemH;

    historyList.style.height = `${totalHeight}px`;
    historyList.style.paddingTop = `${topPad}px`;
    historyList.style.boxSizing = 'border-box';

    const slice = filtered.slice(startIdx, endIdx);
    historyList.innerHTML = slice.map(r => this.renderTransferItem(r)).join('');
  }

  private ensureTransferDelegation(container: HTMLElement): void {
    if (this.transferDelegationBound.has(container)) return;
    this.transferDelegationBound.add(container);

    container.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;

      const pauseBtn = target.closest('.pause-btn') as HTMLElement | null;
      if (pauseBtn?.dataset.id) {
        e.stopPropagation();
        this.handlePause(pauseBtn.dataset.id);
        return;
      }

      const resumeBtn = target.closest('.resume-btn') as HTMLElement | null;
      if (resumeBtn?.dataset.id) {
        e.stopPropagation();
        this.handleResume(resumeBtn.dataset.id);
        return;
      }

      const cancelBtn = target.closest('.cancel-btn') as HTMLElement | null;
      if (cancelBtn?.dataset.id) {
        e.stopPropagation();
        this.handleCancel(cancelBtn.dataset.id);
        return;
      }

      const deleteBtn = target.closest('.delete-btn') as HTMLElement | null;
      if (deleteBtn?.dataset.id) {
        e.stopPropagation();
        this.deleteRecord(deleteBtn.dataset.id);
        return;
      }

      const savePath = target.closest('.save-path.clickable') as HTMLElement | null;
      if (savePath?.dataset.savePath) {
        e.stopPropagation();
        this.delegate?.revealInFileManager(savePath.dataset.savePath);
        return;
      }
    });
  }

  private handlePause(id: string): void {
    const record = this.transferHistory.find(r => r.id === id);
    if (!record || record.status !== 'inprogress') return;
    if (record.type === 'upload') {
      this.delegate?.pauseUpload(id);
    } else {
      this.delegate?.pauseDownload(id);
    }
  }

  private handleResume(id: string): void {
    const record = this.transferHistory.find(r => r.id === id);
    if (!record || record.status !== 'paused') return;
    if (record.type === 'upload') {
      this.delegate?.resumeUpload(id);
    } else {
      this.delegate?.resumeDownload(id);
    }
  }

  private handleCancel(id: string): void {
    const record = this.transferHistory.find(r => r.id === id);
    if (!record || (record.status !== 'inprogress' && record.status !== 'paused' && record.status !== 'pending')) return;
    if (record.type === 'upload') {
      this.delegate?.cancelUpload(id);
    } else {
      this.delegate?.cancelDownload(id);
    }
  }
}
