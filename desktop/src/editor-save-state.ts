// CodeMirror documents are immutable and share unchanged text across edits.
// Keep the exact snapshot requested by each explicit Save, never later edits.
export class EditorSaveState<T> {
  saved: T;
  pending?: T;
  private queued?: T;
  private equal: (a: T, b: T) => boolean;

  constructor(initial: T, equal: (a: T, b: T) => boolean) {
    this.saved = initial;
    this.equal = equal;
  }

  dirty(current: T): boolean {
    // Undo while a write is in flight may match the old file but not the
    // version about to replace it. Keep close protection in that case.
    return !this.equal(current, this.saved)
      || (this.pending !== undefined && !this.equal(current, this.pending))
      || (this.queued !== undefined && !this.equal(current, this.queued));
  }

  request(snapshot: T): boolean {
    if (this.pending !== undefined) {
      this.queued = this.equal(snapshot, this.pending) ? undefined : snapshot;
      return false;
    }
    this.pending = snapshot;
    return true;
  }

  finish(success: boolean): T | undefined {
    if (this.pending === undefined) return;
    if (success) this.saved = this.pending;
    // Never issue a second write after a failure or an ambiguous timeout.
    this.pending = success ? this.queued : undefined;
    this.queued = undefined;
    return this.pending;
  }
}
