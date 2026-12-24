// Sliding-window limiter, one per TMS key. Confirmed bookings go first, then other calls a customer is waiting
// for, then background ones (feed polling, outreach checks), which can never use the last `reserve` slots.
export type Priority = 'write' | 'customer' | 'background';
const RANK: Record<Priority, number> = { write: 0, customer: 1, background: 2 };
type Waiter = { rank: number; go: () => void };

export class RateLimiter {
  private stamps: number[] = [];
  private queue: Waiter[] = [];
  private timer: NodeJS.Timeout | null = null;
  private pausedUntil = 0;
  private readonly max: number;
  private readonly windowMs: number;
  private readonly reserve: number;

  /** The TMS counts arrivals per 60 s. Our window is longer, because a slow call can arrive seconds after we sent it. */
  constructor(max: number, windowMs = 62_500, reserve = Math.floor(max / 3)) {
    this.max = max;
    this.windowMs = windowMs;
    this.reserve = reserve;
  }

  acquire(priority: Priority = 'customer'): Promise<void> {
    return new Promise((resolve) => {
      const w = { rank: RANK[priority], go: resolve };
      const i = this.queue.findIndex((q) => q.rank > w.rank);
      if (i === -1) this.queue.push(w);
      else this.queue.splice(i, 0, w);
      this.drain();
    });
  }

  /** Called on a 429: nobody using this key sends anything until the server says so. */
  pause(ms: number) {
    this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
  }

  private drain() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    for (;;) {
      const head = this.queue[0];
      if (!head) return;
      const now = Date.now();
      this.stamps = this.stamps.filter((t) => now - t < this.windowMs);
      const cap = head.rank === RANK.background ? this.max - this.reserve : this.max;
      let wait = this.pausedUntil - now;
      if (this.stamps.length >= cap) {
        const freeAt = this.stamps[this.stamps.length - cap]! + this.windowMs;
        wait = Math.max(wait, freeAt - now);
      }
      if (wait > 0) {
        this.timer = setTimeout(() => this.drain(), wait + 5);
        return;
      }
      this.stamps.push(now);
      this.queue.shift();
      head.go();
    }
  }
}
