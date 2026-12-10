/**
 * One per server process. Keeps a single store subscription and a single
 * wake-up timer per table, however many event streams for that table are
 * open here, and runs the table's automatic steps when they fall due.
 *
 * Several processes may wake for the same step; the store's version check
 * lets exactly one of them apply it.
 */

import type { RoomService } from './rooms';
import type { RoomDoc, RoomListener, RoomMessage } from './store';

interface Entry {
  listeners: Set<RoomListener>;
  timer: ReturnType<typeof setTimeout> | null;
  ready: Promise<void>;
  unsubscribe: (() => void) | null;
  /** Version of the newest state of the table seen here. */
  version: number;
}

const MAX_DELAY_MS = 10 * 60 * 1000;
/** Never re-check a table sooner than this after a wake-up that changed nothing. */
const MIN_RECHECK_MS = 250;
const RETRY_MS = 1_000;

export type Logger = (message: string, error?: unknown) => void;

export class RoomHub {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly service: RoomService,
    private readonly log: Logger = () => {},
  ) {}

  /** Number of tables with at least one stream open in this process. */
  get size(): number {
    return this.entries.size;
  }

  /** Starts delivering a table's messages to `listener`. Returns a function that stops it. */
  async join(code: string, listener: RoomListener): Promise<() => void> {
    let entry = this.entries.get(code);
    if (!entry) {
      const created: Entry = {
        listeners: new Set(),
        timer: null,
        unsubscribe: null,
        ready: Promise.resolve(),
        version: 0,
      };
      created.ready = this.service.store
        .subscribe(code, (message) => this.deliver(code, message))
        .then((unsubscribe) => {
          created.unsubscribe = unsubscribe;
        });
      this.entries.set(code, created);
      entry = created;
    }
    entry.listeners.add(listener);
    try {
      await entry.ready;
    } catch (error) {
      this.leave(code, listener);
      throw error;
    }
    return () => this.leave(code, listener);
  }

  /**
   * Tells the hub a state of a table, so that it can set its timer. States
   * can arrive out of order; one that is older than what is known is ignored.
   */
  observe(room: RoomDoc): void {
    const entry = this.entries.get(room.code);
    if (!entry || room.version < entry.version) return;
    entry.version = room.version;
    this.schedule(room.code, this.service.nextWake(room));
  }

  private leave(code: string, listener: RoomListener): void {
    const entry = this.entries.get(code);
    if (!entry) return;
    entry.listeners.delete(listener);
    if (entry.listeners.size > 0) return;
    if (entry.timer) clearTimeout(entry.timer);
    this.entries.delete(code);
    void entry.ready.then(() => entry.unsubscribe?.()).catch(() => {});
  }

  private deliver(code: string, message: RoomMessage): void {
    const entry = this.entries.get(code);
    if (!entry) return;
    if (message.kind === 'update') this.observe(message.room);
    for (const listener of [...entry.listeners]) {
      try {
        listener(message);
      } catch (error) {
        this.log('stream listener failed', error);
      }
    }
  }

  private schedule(code: string, wakeAt: number | null): void {
    const entry = this.entries.get(code);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    if (wakeAt === null) return;
    // A little jitter keeps several processes from colliding on the same step.
    const delay = Math.min(
      Math.max(wakeAt - this.service.now(), 0) + Math.random() * 60,
      MAX_DELAY_MS,
    );
    entry.timer = setTimeout(() => void this.wake(code), delay);
  }

  private async wake(code: string): Promise<void> {
    const entry = this.entries.get(code);
    if (!entry) return;
    entry.timer = null;
    try {
      const room = await this.service.tick(code);
      if (!room || this.entries.get(code) !== entry || entry.timer) return;
      if (room.version < entry.version) return;
      entry.version = room.version;
      const next = this.service.nextWake(room);
      if (next !== null) this.schedule(code, Math.max(next, this.service.now() + MIN_RECHECK_MS));
    } catch (error) {
      this.log(`tick failed for ${code}`, error);
      this.schedule(code, this.service.now() + RETRY_MS);
    }
  }
}
