// Batching layer that buffers rows and flushes on a size or time threshold.
// A single in-flight flush is guaranteed so onFlush never runs concurrently with itself.

export interface BufferConfig {
  /** Flush when this many rows accumulate. */
  bufferSize: number;
  /** Flush this many milliseconds after the first row of a batch is added. */
  bufferTimeoutMs: number;
  /** Called with the accumulated rows when the buffer flushes. */
  onFlush: (rows: Record<string, unknown>[]) => Promise<void>;
}

export class EventBuffer {
  private rows: Record<string, unknown>[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> = Promise.resolve();
  private readonly config: BufferConfig;

  constructor(config: BufferConfig) {
    this.config = config;
  }

  add(row: Record<string, unknown>): void {
    this.rows.push(row);
    if (this.rows.length === 1) {
      this.timer = setTimeout(() => {
        void this.flush();
      }, this.config.bufferTimeoutMs);
    }
    if (this.rows.length >= this.config.bufferSize) {
      void this.flush();
    }
  }

  // Flush drains the current rows and runs onFlush, serializing behind any in-flight flush.
  flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.rows.length === 0) return this.flushing;

    const batch = this.rows;
    this.rows = [];
    this.flushing = this.flushing.then(() => this.config.onFlush(batch));
    return this.flushing;
  }
}
