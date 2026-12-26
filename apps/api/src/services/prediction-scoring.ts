import { prisma } from '../db/prisma';
import { bucketForRuns, scoreForPrediction, type RunsBucket } from '../domain/predictions';
export { bucketForRuns, scoreForPrediction };
export type { RunsBucket };
export async function scoreCompletedOver(matchId: string, innings: number, over: number): Promise<void> {
  const balls = await prisma.ball.findMany({ where: { matchId, innings, overNumber: over }, select: { totalRuns: true, extrasType: true } });
  const legalBalls = balls.filter((ball) => ball.extrasType !== 'wide' && ball.extrasType !== 'no_ball').length;
  if (legalBalls < 6) return;
  const actual = bucketForRuns(balls.reduce((sum, ball) => sum + ball.totalRuns, 0));
  const predictions = await prisma.prediction.findMany({ where: { matchId, innings, over }, select: { id: true, bucket: true } });
  await prisma.$transaction(predictions.map((prediction) => prisma.prediction.update({
    where: { id: prediction.id }, data: { points: scoreForPrediction(prediction.bucket as RunsBucket, actual) },
  })));
}