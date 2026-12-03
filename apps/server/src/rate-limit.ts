export class RateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #hits = new Map<string, { start: number; count: number }>();

  constructor(limit: number, windowMs: number, now: () => number) {
    this.#limit = limit;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  // 返回需要等待的秒数，0 表示放行。
  take(key: string): number {
    const now = this.#now();
    if (this.#hits.size > 10_000) this.#sweep(now);
    const hit = this.#hits.get(key);
    if (!hit || now - hit.start >= this.#windowMs) {
      this.#hits.set(key, { start: now, count: 1 });
      return 0;
    }
    hit.count += 1;
    if (hit.count <= this.#limit) return 0;
    return Math.ceil((hit.start + this.#windowMs - now) / 1000);
  }

  #sweep(now: number): void {
    for (const [key, hit] of this.#hits) if (now - hit.start >= this.#windowMs) this.#hits.delete(key);
  }
}
