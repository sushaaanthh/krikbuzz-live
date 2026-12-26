import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { AppError } from '../errors/app-error';
import { requireAuth } from '../middleware/auth';

export const predictionsRouter = Router();
const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(20),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

predictionsRouter.post('/:id/predictions', requireAuth, async (req, res) => {
  const matchId = z.string().min(1).max(100).parse(req.params.id);
  const input = predictionSchema.parse(req.body);
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw new AppError('Match not found.', { statusCode: 404, code: 'MATCH_NOT_FOUND' });
  if (input.innings !== match.currentInnings) {
    throw new AppError('Predictions are only open for the current innings.', { statusCode: 409, code: 'PREDICTION_INNINGS_LOCKED' });
  }

  const latestBall = await prisma.ball.findFirst({
    where: { matchId, innings: input.innings },
    orderBy: { seq: 'desc' },
    select: { overNumber: true },
  });
  const nextOver = latestBall ? latestBall.overNumber + 1 : 1;
  if (input.over !== nextOver) {
    throw new AppError('Predictions are only accepted for the next over before it begins.', { statusCode: 409, code: 'PREDICTION_LOCKED' });
  }

  const prediction = await prisma.prediction.create({
    data: { userId: req.user!.id, matchId, ...input },
    select: { id: true, innings: true, over: true, bucket: true, points: true, createdAt: true },
  });
  res.status(201).json({ prediction });
});

predictionsRouter.get('/:id/leaderboard', async (req, res) => {
  const matchId = z.string().min(1).max(100).parse(req.params.id);
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
  if (!match) throw new AppError('Match not found.', { statusCode: 404, code: 'MATCH_NOT_FOUND' });
  const totals = await prisma.prediction.groupBy({
    by: ['userId'],
    where: { matchId },
    _sum: { points: true },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: totals.map((entry) => entry.userId) } },
    select: { id: true, name: true },
  });
  const names = new Map(users.map((user) => [user.id, user.name]));
  const leaderboard = totals
    .map((entry) => ({ userId: entry.userId, name: names.get(entry.userId) ?? 'Fan', points: entry._sum.points ?? 0 }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
    .map((entry, index) => ({ rank: index + 1, ...entry }));
  res.json({ leaderboard });
});
