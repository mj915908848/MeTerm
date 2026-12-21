import { invoke, Channel } from '@tauri-apps/api/core';
import { MsgInput, MsgResize } from './protocol';
import type { ManagedTerminal } from './terminal-types';

export interface TerminalTransport {
  send(data: Uint8Array): void;
  close(): void;
  readonly connected: boolean;
  onmessage: ((data: ArrayBuffer) => void) | null;
  onclose: (() => void) | null;
}

/** Backend error meaning this IPC connection was dropped server-side
 *  (`IPC_CLIENT_STALE` in `commands/ipc_terminal.rs`). */
export const IPC_CLIENT_STALE = 'ipc-client-stale';

export function isIpcClientStaleError(error: unknown): boolean {
  return String(error).includes(IPC_CLIENT_STALE);
}

export class IpcTransport implements TerminalTransport {
  private _connected = false;
  private _sessionId: string;
  private _clientId: string | null = null;
  private _connGen: number | null = null;
  /** Tauri commands can execute concurrently; terminal bytes must not. */
  private _inputQueue: Promise<void> = Promise.resolve();
  /** Per-transfer queues to serialize ipc_session_control invokes per transferId */
  private _controlQueues: Map<number, Promise<void>> = new Map();
  onmessage: ((data: ArrayBuffer) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(sessionId: string, private readonly reconnectClientId: string | null = null) { this._sessionId = sessionId; }

  get connected(): boolean { return this._connected; }
  get clientId(): string | null { return this._clientId; }

  // Count parser completions, not channel deliveries. Initial replay can
  // finish before the connect invoke returns its generation.
  private consumed = 0;
  private reported = 0;
  private reporting = false;

  outputConsumed(frameBytes: number): void {
    this.consumed += Math.max(1024, frameBytes);
    this.flushConsumption();
  }

  private flushConsumption(): void {
    if (this.reporting || !this._connected || this.consumed - this.reported < 128 * 1024) return;
    const total = this.consumed;
    this.reporting = true;
    void invoke('ipc_session_output_ack', {
      sessionId: this._sessionId, clientId: this._clientId, connGen: this._connGen, total,
    }).then(() => {
      this.reported = total;
      this.reporting = false;
      this.flushConsumption();
    }, error => {
      this.handleInvokeError('Output acknowledgement failed:', error);
      if (!this._connected) return;
      // Cumulative reports can be retried even if only the response was lost.
      setTimeout(() => {
        this.reporting = false;
        this.flushConsumption();
      }, 250);
    });
  }

  async connect(): Promise<{ client_id: string; role: string; cols: number; rows: number }> {
    // The backend sends raw bytes (`InvokeResponseBody::Raw`), which arrive as
    // an ArrayBuffer. Accept the old number[] shape too, defensively.
    const channel = new Channel<ArrayBuffer | ArrayBufferView | number[]>();
    channel.onmessage = (payload) => {
      if (!this.onmessage) return;
      if (payload instanceof ArrayBuffer) {
        this.onmessage(payload);
      } else if (ArrayBuffer.isView(payload)) {
        const view = new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
        this.onmessage(view.slice().buffer);
      } else {
        this.onmessage(new Uint8Array(payload).buffer);
      }
    };

    const raw = await invoke<string>('ipc_connect_session', {
      sessionId: this._sessionId,
      clientId: this.reconnectClientId,
      onOutput: channel,
    });
    const hello = JSON.parse(raw);
    this._clientId = hello.client_id;
    this._connGen = hello.conn_gen;
    this._connected = true;
    this.flushConsumption();
    return hello;
  }

  send(data: Uint8Array): void {
    if (!this._connected || !this._clientId || this._connGen === null) return;
    const msgType = data[0];
    // Snapshot queued frames, including the message type. A full backing
    // buffer avoids sending unrelated bytes from a caller's subarray.
    const frame = data.slice();
    const payload = frame.subarray(1);

    // A queued invoke may outlive its owner during wake or pane teardown.
    const clientId = this._clientId;
    const connGen = this._connGen;
    const isCurrent = () => this._connected && this._clientId === clientId && this._connGen === connGen;

    const headers = {
      'x-session-id': encodeURIComponent(this._sessionId),
      'x-client-id': encodeURIComponent(clientId),
      'x-conn-gen': String(connGen),
    };
    if (msgType === MsgInput) {
      this._inputQueue = this._inputQueue.then(() =>
        !isCurrent() ? undefined : invoke('ipc_session_input', frame, { headers }) as Promise<void>
      ).catch((error) => this.handleInvokeError('IPC input error:', error));
    } else if (msgType === MsgResize) {
      if (payload.length >= 4) {
        const cols = (payload[0] << 8) | payload[1];
        const rows = (payload[2] << 8) | payload[3];
        void invoke('ipc_session_resize', {
          sessionId: this._sessionId,
          clientId,
          connGen,
          cols, rows,
        }).catch((error) => this.handleInvokeError('IPC resize error:', error));
      }
    } else {
      // Per-transfer queues to guarantee ordering within each transfer while
      // allowing different transfers to proceed in parallel.
      let queueKey = 0;
      if ((msgType === 0x0c || msgType === 0x0d || msgType === 0x0e || msgType === 0x14 || msgType === 0x15
           || msgType === 0x20 || msgType === 0x21 || msgType === 0x22) && payload.length >= 4) {
        if (msgType === 0x0d) {
          // Upload chunk: payload starts with [4B transferId]
          queueKey = (payload[0] << 24) | (payload[1] << 16) | (payload[2] << 8) | payload[3];
        } else {
          // JSON payloads: try parse transferId
          try {
            const json = JSON.parse(new TextDecoder().decode(payload));
            queueKey = json.transferId || 0;
          } catch { queueKey = 0; }
        }
      }

      let queue = this._controlQueues.get(queueKey) || Promise.resolve();
      queue = queue.then(() =>
        !isCurrent() ? undefined : invoke('ipc_session_control', frame, { headers }) as Promise<void>
      ).catch(err => this.handleInvokeError('IPC control error:', err));
      this._controlQueues.set(queueKey, queue);
      void queue.then(() => {
        if (this._controlQueues.get(queueKey) === queue) this._controlQueues.delete(queueKey);
      });
    }
  }

  /** The backend dropped this connection (it no longer accepts our frames
   *  and stopped sending output). Surface it as a close so the owner can
   *  reconnect, instead of leaving a terminal that silently ignores input. */
  private handleInvokeError(label: string, error: unknown): void {
    // A missed session-end notification also leaves a dead transport.
    // Reattaching once lets connectIpc confirm the loss and offer SSH retry.
    if (!isIpcClientStaleError(error) && String(error) !== 'session not found') {
      console.error(label, error);
      return;
    }
    if (!this._connected) return;
    this._connected = false;
    this._clientId = null;
    this._connGen = null;
    this.onclose?.();
  }

  close(): void {
    this.onmessage = null;
    if (this._connected && this._clientId && this._connGen !== null) {
      void invoke('ipc_disconnect_session', {
        sessionId: this._sessionId,
        clientId: this._clientId,
        connGen: this._connGen,
      });
    }
    this._connected = false;
    this._clientId = null;
    this._connGen = null;
  }
}

export function sendToTerminal(mt: ManagedTerminal, data: Uint8Array): void {
  if (mt.transport && mt.transport.connected) {
    mt.transport.send(data);
  } else if (mt.ws && mt.ws.readyState === WebSocket.OPEN) {
    mt.ws.send(data);
  }
}
