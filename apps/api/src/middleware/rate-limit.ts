import type { Request, RequestHandler } from 'express';
import { AppError } from '../errors/app-error';

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {
    if (!Number.isInteger(limit) || limit < 1 || windowMs < 1) {
      throw new RangeError('Rate-limit settings must be positive.');
    }
  }

  consume(key: string, now = Date.now()): { allowed: boolean; retryAfterMs: number } {
    const active = (this.hits.get(key) ?? []).filter((timestamp) => now - timestamp < this.windowMs);
    if (active.length >= this.limit) {
      this.hits.set(key, active);
      return { allowed: false, retryAfterMs: Math.max(1, this.windowMs - (now - active[0]!)) };
    }

    active.push(now);
    this.hits.set(key, active);

    if (this.hits.size > 10_000) {
      for (const [bucketKey, timestamps] of this.hits) {
        if (!timestamps.some((timestamp) => now - timestamp < this.windowMs)) this.hits.delete(bucketKey);
      }
    }
    return { allowed: true, retryAfterMs: 0 };
  }
}

export function createRateLimit(options: {
  limit: number;
  windowMs: number;
  key: (request: Request) => string;
  code: string;
  message: string;
}): RequestHandler {
  const limiter = new SlidingWindowLimiter(options.limit, options.windowMs);
  return (request, response, next) => {
    const result = limiter.consume(options.key(request));
    if (!result.allowed) {
      response.setHeader('Retry-After', String(Math.max(1, Math.ceil(result.retryAfterMs / 1000))));
      next(new AppError(options.message, {
        statusCode: 429,
        code: options.code,
        details: { retryAfterMs: result.retryAfterMs },
      }));
      return;
    }
    next();
  };
}
