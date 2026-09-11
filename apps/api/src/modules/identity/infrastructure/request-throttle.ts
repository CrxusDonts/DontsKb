import { RequestThrottled } from '../domain/device-authorization';

/** In-memory fixed-window throttle keyed by arbitrary strings (source address, user code
 * attempts). Same scope and lifetime as LoginThrottle: per process, best effort. */
export class RequestThrottle {
  private readonly buckets = new Map<string, { count: number; expiresAt: number }>();
  constructor(private readonly capacity = 10_000) {}

  consume(key: string, limit: number, windowMs: number, now: number): void {
    for (const [bucketKey, bucket] of this.buckets) {
      if (bucket.expiresAt <= now) this.buckets.delete(bucketKey);
    }
    const bucket = this.buckets.get(key);
    if (bucket !== undefined && bucket.expiresAt > now && bucket.count >= limit) {
      throw new RequestThrottled(Math.max(1, Math.ceil((bucket.expiresAt - now) / 1000)));
    }
    if (this.buckets.size >= this.capacity && bucket === undefined) {
      throw new RequestThrottled(60);
    }
    const next = bucket && bucket.expiresAt > now ? bucket : { count: 0, expiresAt: now + windowMs };
    next.count += 1;
    this.buckets.set(key, next);
  }
}
