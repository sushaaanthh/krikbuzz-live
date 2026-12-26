export type RunsBucket = '0-5' | '6-10' | '11+';
export function bucketForRuns(runs: number): RunsBucket {
  if (!Number.isFinite(runs) || runs < 0) throw new RangeError('Runs must be a finite non-negative number.');
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}
export function scoreForPrediction(predicted: RunsBucket, actual: RunsBucket): number {
  const order: RunsBucket[] = ['0-5', '6-10', '11+'];
  const distance = Math.abs(order.indexOf(predicted) - order.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}