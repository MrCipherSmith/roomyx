import { statSync, watch } from "node:fs";
import type { FSWatcher } from "node:fs";

/**
 * Tells listeners that a room log grew (D-23).
 *
 * The log is append-only and written by another process as often as by this one,
 * so the server cannot know a message landed by being the one that wrote it. It
 * looks at the file — once per room, however many clients are attached, which is
 * the whole point: each client used to look every second, one `room.get_transcript`
 * apiece.
 *
 * `fs.watch` is the fast path and an unreliable one (it can be missed on network
 * filesystems and under some container mounts), so a slow `stat` runs beside it.
 * Growth is what is compared, never the event: an append-only file only gets
 * longer, and a duplicate event is then a no-op.
 *
 * Nothing runs while nobody listens — a room with no subscriber holds no
 * descriptor and no timer.
 */
export class LogWatcher {
  private readonly listeners = new Set<() => void>();
  private watcher: FSWatcher | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private size = 0;

  constructor(
    private readonly path: string,
    private readonly fallbackMs = 2000,
  ) {}

  /** Returns the function that stops listening. */
  on(listener: () => void): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stop();
    };
  }

  close(): void {
    this.listeners.clear();
    this.stop();
  }

  private start(): void {
    this.size = this.currentSize();
    try {
      this.watcher = watch(this.path, { persistent: false }, () => this.check());
      this.watcher.on("error", () => undefined);
    } catch {
      // The stat below still sees every append; the watcher only makes it quicker.
    }
    this.timer = setInterval(() => this.check(), this.fallbackMs);
    this.timer.unref();
  }

  private stop(): void {
    this.watcher?.close();
    this.watcher = undefined;
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private currentSize(): number {
    try {
      return statSync(this.path).size;
    } catch {
      return this.size;
    }
  }

  private check(): void {
    const size = this.currentSize();
    if (size <= this.size) return;
    this.size = size;
    for (const listener of [...this.listeners]) listener();
  }
}
