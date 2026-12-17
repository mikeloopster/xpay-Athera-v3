interface Bucket {
  timestamps: number[];
}

export class SlidingWindowLimiter {
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly buckets: Map<string, Bucket>;
  private readonly maxBuckets: number;

  constructor(windowMs: number, maxRequests: number, maxBuckets = 5000) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.maxBuckets = maxBuckets;
    this.buckets = new Map<string, Bucket>();
  }

  check(key: string): { allowed: boolean; retryAfterSec: number; remaining: number } {
    const now = Date.now();
    const cutoff = now - this.windowMs;

    if (this.buckets.size > this.maxBuckets) {
      for (const [k, bucket] of this.buckets.entries()) {
        if (bucket.timestamps.length === 0 || bucket.timestamps[bucket.timestamps.length - 1] <= cutoff) {
          this.buckets.delete(k);
        }
      }
    }

    const bucket = this.buckets.get(key) ?? { timestamps: [] };
    const recent = bucket.timestamps.filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      bucket.timestamps = recent;
      this.buckets.set(key, bucket);
      const retryAfterMs = Math.max(1000, recent[0] + this.windowMs - now);
      return {
        allowed: false,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
        remaining: 0,
      };
    }

    recent.push(now);
    bucket.timestamps = recent;
    this.buckets.set(key, bucket);

    return {
      allowed: true,
      retryAfterSec: 0,
      remaining: Math.max(0, this.maxRequests - recent.length),
    };
  }
}

export const stkIpLimiter = new SlidingWindowLimiter(60_000, 12);
export const stkPhoneLimiter = new SlidingWindowLimiter(60_000, 3);
export const statusIpLimiter = new SlidingWindowLimiter(60_000, 120);
export const authIpLimiter = new SlidingWindowLimiter(60_000, 10);
