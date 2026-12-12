/** Token buckets keyed by player / IP, in this process's memory (the command flood limit: a socket lives on one process). */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();
  constructor(
    private capacity: number,
    private refillPerSec: number,
    private now: () => number = Date.now,
  ) {}

  /** Takes one token for `key`; false when the bucket is empty. */
  take(key: string): boolean {
    const t = this.now();
    const b = this.buckets.get(key) ?? { tokens: this.capacity, at: t };
    b.tokens = Math.min(this.capacity, b.tokens + ((t - b.at) / 1000) * this.refillPerSec);
    b.at = t;
    if (b.tokens < 1) {
      this.buckets.set(key, b);
      return false;
    }
    b.tokens -= 1;
    this.buckets.set(key, b);
    if (this.buckets.size > 50_000) this.prune();
    return true;
  }

  private prune(): void {
    const t = this.now();
    for (const [k, b] of this.buckets) if (t - b.at > 600_000) this.buckets.delete(k);
  }
}

/**
 * The same token bucket, shared by every server process through PostgreSQL (one atomic statement).
 * Keys are stored as an HMAC with the server secret, so no IP address or player id is written down.
 */
export class SharedRateLimiter {
  constructor(
    private db: import('./db').Db,
    private secret: string,
    private scope: string,
    private capacity: number,
    private refillPerSec: number,
    private now: () => number = Date.now,
  ) {}

  async take(key: string): Promise<boolean> {
    const { createHmac } = await import('node:crypto');
    const k = createHmac('sha256', this.secret).update(`${this.scope}:${key}`).digest();
    const r = await this.db.query(
      `INSERT INTO rate_buckets AS b (key, tokens, at_ms) VALUES ($1, $2::double precision - 1, $3)
       ON CONFLICT (key) DO UPDATE SET tokens = LEAST($2::double precision, b.tokens + ($3 - b.at_ms) / 1000.0 * $4) - 1, at_ms = $3
       WHERE LEAST($2::double precision, b.tokens + ($3 - b.at_ms) / 1000.0 * $4) >= 1
       RETURNING tokens`,
      [k, this.capacity, this.now(), this.refillPerSec],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /** Drops buckets untouched for ten minutes (full again by then). */
  static async prune(db: import('./db').Db, now = Date.now()): Promise<void> {
    await db.query('DELETE FROM rate_buckets WHERE at_ms < $1', [now - 600_000]);
  }
}
