import { prisma } from '../db/prisma';

export type RunsBucket = '0-5' | '6-10' | '11+';

export function bucketForRuns(runs: number): RunsBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scoreForPrediction(predicted: RunsBucket, actual: RunsBucket): number {
  if (predicted === actual) return 10;
  const order: RunsBucket[] = ['0-5', '6-10', '11+'];
  return Math.abs(order.indexOf(predicted) - order.indexOf(actual)) === 1 ? 3 : 0;
}

export async function scoreCompletedOver(matchId: string, innings: number, over: number): Promise<void> {
  const balls = await prisma.ball.findMany({
    where: { matchId, innings, overNumber: over },
    select: { totalRuns: true, extrasType: true },
  });
  const legalBalls = balls.filter((ball) => ball.extrasType !== 'wide' && ball.extrasType !== 'no_ball').length;
  if (legalBalls < 6) return;
  const actual = bucketForRuns(balls.reduce((sum, ball) => sum + ball.totalRuns, 0));
  const predictions = await prisma.prediction.findMany({
    where: { matchId, innings, over },
    select: { id: true, bucket: true },
  });
  await prisma.$transaction(
    predictions.map((prediction) =>
      prisma.prediction.update({
        where: { id: prediction.id },
        data: { points: scoreForPrediction(prediction.bucket as RunsBucket, actual) },
      }),
    ),
  );
}
