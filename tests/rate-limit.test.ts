import test from 'node:test';
import assert from 'node:assert/strict';
import { SlidingWindowLimiter } from '../apps/api/src/middleware/rate-limit';

test('sliding window allows requests up to the configured limit', () => {
  const limiter = new SlidingWindowLimiter(2, 1000);
  assert.equal(limiter.consume('fan', 1000).allowed, true);
  assert.equal(limiter.consume('fan', 1100).allowed, true);
  const blocked = limiter.consume('fan', 1200);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 800);
});

test('sliding window expires old requests and isolates keys', () => {
  const limiter = new SlidingWindowLimiter(1, 1000);
  assert.equal(limiter.consume('fan-a', 1000).allowed, true);
  assert.equal(limiter.consume('fan-b', 1001).allowed, true);
  assert.equal(limiter.consume('fan-a', 2000).allowed, true);
});

test('rejects invalid rate-limit configuration', () => {
  assert.throws(() => new SlidingWindowLimiter(0, 1000), RangeError);
  assert.throws(() => new SlidingWindowLimiter(1, 0), RangeError);
});
