import { LoginThrottled } from '../domain/auth-session';

export class LoginThrottle {
  private readonly buckets = new Map<string, { count: number; expiresAt: number }>();
  constructor(private readonly capacity = 10000) {}
  consume(email: string, source: string, now: number): void {
    for (const [key, bucket] of this.buckets) if (bucket.expiresAt <= now) this.buckets.delete(key);
    const limits = [
      [`account:${email.trim().toLowerCase()}`, 5],
      [`source:${source}`, 30],
    ] as const;
    const missing = limits.filter(([key]) => !this.buckets.has(key)).length;
    if (
      this.buckets.size + missing > this.capacity ||
      limits.some(([key, limit]) => (this.buckets.get(key)?.count ?? 0) >= limit)
    )
      throw new LoginThrottled();
    for (const [key] of limits) {
      const bucket = this.buckets.get(key) ?? { count: 0, expiresAt: now + 60_000 };
      bucket.count++;
      this.buckets.set(key, bucket);
    }
  }
}
