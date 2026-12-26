import test from 'node:test';
import assert from 'node:assert/strict';
import { bucketForRuns, scoreForPrediction } from '../apps/api/src/domain/predictions';

test('classifies run totals into prediction buckets', () => {
  assert.equal(bucketForRuns(0), '0-5'); assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10'); assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+'); assert.equal(bucketForRuns(42), '11+');
});
test('rejects negative and non-finite run totals', () => {
  assert.throws(() => bucketForRuns(-1), RangeError);
  assert.throws(() => bucketForRuns(Number.NaN), RangeError);
  assert.throws(() => bucketForRuns(Number.POSITIVE_INFINITY), RangeError);
});
test('awards 10 points for an exact prediction', () => {
  for (const bucket of ['0-5', '6-10', '11+'] as const) assert.equal(scoreForPrediction(bucket, bucket), 10);
});
test('awards 3 points for an adjacent bucket and zero for a distant bucket', () => {
  assert.equal(scoreForPrediction('0-5', '6-10'), 3);
  assert.equal(scoreForPrediction('6-10', '0-5'), 3);
  assert.equal(scoreForPrediction('6-10', '11+'), 3);
  assert.equal(scoreForPrediction('11+', '6-10'), 3);
  assert.equal(scoreForPrediction('0-5', '11+'), 0);
  assert.equal(scoreForPrediction('11+', '0-5'), 0);
});