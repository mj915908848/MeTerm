// ─── Paste gesture coordination (AI image attachment) ──────
//
// Pasting an image into the AI bar or side panel is observed by two
// independent paths:
//
//   1. a document-level Cmd/Ctrl+V keydown listener — the only path that
//      works on macOS WKWebView for screenshot / NSImage pasteboards, and
//   2. the document `paste` event — which carries image files on other
//      clipboards and fires with an empty payload for some WKWebView
//      pasteboards.
//
// Without coordination both paths read the same pasteboard for a single
// keystroke, attaching the image twice. A gesture ties both paths to one
// keystroke: keydown starts it, the `paste` event claims it (text or
// image), and the native pasteboard read records whether an image has
// already been queued.

export interface PasteGesture<TInstance> {
  readonly id: number;
  readonly instance: TInstance;
  /** The `paste` event claimed this keystroke; the keydown fallback should stand down. */
  pasteEventHandled: boolean;
  /** A native pasteboard read has been started for this gesture. */
  nativeStarted: boolean;
  /** An image has already been queued (or is being queued) for this gesture. */
  attached: boolean;
}

/** How long the keydown path waits for a `paste` event before reading natively. */
export const NATIVE_PASTE_FALLBACK_DELAY_MS = 50;

/** How long a started gesture stays claimable by a late `paste` event. */
export const PASTE_GESTURE_TTL_MS = 1000;

export class PasteGestureCoordinator<TInstance> {
  private _seq = 0;
  private _active: PasteGesture<TInstance> | null = null;
  private _expiry: ReturnType<typeof setTimeout> | null = null;
  private readonly _delayMs: number;
  private readonly _ttlMs: number;

  constructor(delayMs = NATIVE_PASTE_FALLBACK_DELAY_MS, ttlMs = PASTE_GESTURE_TTL_MS) {
    this._delayMs = delayMs;
    this._ttlMs = ttlMs;
  }

  /**
   * Start a gesture for a paste keystroke. Invokes `onNativeFallback` after a
   * short grace period unless the `paste` event claimed the gesture first.
   */
  begin(
    instance: TInstance,
    onNativeFallback: (gesture: PasteGesture<TInstance>) => void,
  ): PasteGesture<TInstance> {
    const gesture = this._make(instance);
    this._active = gesture;
    this._clearExpiry();

    setTimeout(() => {
      if (gesture.pasteEventHandled || gesture.attached) return;
      onNativeFallback(gesture);
    }, this._delayMs);

    this._expiry = setTimeout(() => {
      if (this._active === gesture) this._active = null;
      this._expiry = null;
    }, this._ttlMs);

    return gesture;
  }

  /** The open gesture a `paste` event for `instance` may claim. */
  activeFor(instance: TInstance): PasteGesture<TInstance> | null {
    const gesture = this._active;
    return gesture && gesture.instance === instance ? gesture : null;
  }

  /** Hand the gesture over to a `paste` event so the keydown fallback stands down. */
  claimByPasteEvent(gesture: PasteGesture<TInstance>): void {
    gesture.pasteEventHandled = true;
    if (this._active === gesture) {
      this._active = null;
      this._clearExpiry();
    }
  }

  /** A gesture for entry points that are not keystrokes (toolbar button, menu paste). */
  standalone(instance: TInstance): PasteGesture<TInstance> {
    const gesture = this._make(instance);
    gesture.pasteEventHandled = true;
    return gesture;
  }

  private _make(instance: TInstance): PasteGesture<TInstance> {
    return {
      id: ++this._seq,
      instance,
      pasteEventHandled: false,
      nativeStarted: false,
      attached: false,
    };
  }

  private _clearExpiry(): void {
    if (this._expiry !== null) {
      clearTimeout(this._expiry);
      this._expiry = null;
    }
  }
}
