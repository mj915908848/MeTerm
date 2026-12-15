import { getLanguage } from './i18n';
import type { TransferRecord } from './file-transfer-history';
import type { DownloadSelection } from './file-download-batch';

interface QueueHost {
  counts(): { uploads: number; downloads: number; waiting: number };
  records(): TransferRecord[];
  drain(): void;
  heartbeat(): void;
  retry(files: DownloadSelection[]): Promise<boolean>;
}

/** One per FileManager. Shared history is never authority to read a remote path. */
export class SessionQueue {
  private readonly regularFiles = new WeakSet<object>();
  private readonly views = new Map<'drawer' | 'sidebar', () => void>();
  private held = false;
  private limit = 3;
  private choosing = false;
  private scheduled = false;
  private timer?: number;
  private host: QueueHost;

  constructor(host: QueueHost) { this.host = host; }

  get slots(): number { return this.held ? 0 : this.limit; }

  track(record: object): void { this.regularFiles.add(record); }

  private failed() {
    return this.host.records().filter(r => this.regularFiles.has(r) &&
      r.type === 'download' && r.status === 'failed');
  }

  private async retryFailed() {
    if (this.choosing) return;
    const records = this.failed();
    if (!records.length) return;
    this.choosing = true;
    this.refresh();
    try {
      const queued = await this.host.retry(records.map(r => ({ path: r.path, size: r.size, isDir: false })));
      if (queued) for (const record of records) this.regularFiles.delete(record);
    } finally {
      this.choosing = false;
      this.refresh();
    }
  }

  dispose(): void {
    window.clearInterval(this.timer);
    this.views.clear();
  }

  // A held queue produces no progress events to refresh its cross-window heartbeat.
  private syncHeartbeat(): void {
    if (this.held && this.host.counts().waiting > 0) {
      this.timer ??= window.setInterval(() => this.host.heartbeat(), 10000);
    } else if (this.timer !== undefined) {
      window.clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  // Record creation precedes queue insertion. Read counts after synchronous changes settle.
  refresh(): void {
    if (this.scheduled || !this.views.size) return;
    this.scheduled = true;
    requestAnimationFrame(() => {
      this.scheduled = false;
      if (this.views.size) this.syncHeartbeat();
      for (const update of this.views.values()) update();
    });
  }

  mount(container: HTMLElement, mode: 'drawer' | 'sidebar'): void {
    const zh = getLanguage() === 'zh';
    const bar = document.createElement('div');
    bar.className = 'session-queue';
    const summary = document.createElement('span');
    const concurrency = document.createElement('select');
    concurrency.title = zh ? '上传和下载各自的并发上限' : 'Concurrent slots per direction';
    concurrency.setAttribute('aria-label', concurrency.title);
    for (const n of [1, 2, 3]) {
      concurrency.add(new Option(zh ? `并发 ${n}` : `${n} per direction`, String(n)));
    }
    concurrency.onchange = () => {
      const limit = Number(concurrency.value);
      if (![1, 2, 3].includes(limit)) return;
      this.limit = limit;
      if (!this.held) this.host.drain();
      this.refresh();
    };
    const hold = document.createElement('button');
    hold.title = zh ? '仅控制本连接的新任务，已开始的传输继续运行' :
      'Only affects new starts on this connection. Running transfers continue.';
    hold.onclick = () => {
      this.held = !this.held;
      if (!this.held) this.host.drain();
      this.refresh();
    };
    const retry = document.createElement('button');
    retry.title = zh ? '将本连接失败的普通文件下载到新文件夹' :
      'Retry failed file downloads from this connection in a new folder';
    retry.onclick = () => void this.retryFailed();
    bar.append(summary, concurrency, hold, retry);
    container.prepend(bar);
    const update = () => {
      const { uploads, downloads, waiting } = this.host.counts();
      summary.textContent = (zh ? '本连接' : 'This session') + `  ↑ ${uploads}  ↓ ${downloads}  ·  ` +
        (zh ? `等待 ${waiting}` : `${waiting} queued`);
      concurrency.value = String(this.limit);
      hold.textContent = this.held ? (zh ? '继续队列' : 'Resume queue') : (zh ? '暂缓新任务' : 'Hold queue');
      hold.setAttribute('aria-pressed', String(this.held));
      const count = this.failed().length;
      retry.hidden = !count;
      retry.disabled = this.choosing;
      retry.textContent = (zh ? '重试失败下载' : 'Retry downloads') + ` (${count})`;
    };
    this.views.set(mode, update);
    update();
  }
}
