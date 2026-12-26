import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { AppError } from '../errors/app-error';

export const matchesRouter = Router();

const sinceSchema = z.coerce.number().int().min(0).default(0);

matchesRouter.get('/', async (_req, res) => {
  const matches = await prisma.match.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { id: true, name: true, status: true, currentInnings: true, createdAt: true },
  });
  res.json({ matches });
});

matchesRouter.get('/:id/balls', async (req, res) => {
  const matchId = z.string().min(1).max(100).parse(req.params.id);
  const since = sinceSchema.parse(req.query.since ?? 0);
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
  if (!match) throw new AppError('Match not found.', { statusCode: 404, code: 'MATCH_NOT_FOUND' });

  const balls = await prisma.ball.findMany({
    where: { matchId, seq: { gt: since } },
    orderBy: { seq: 'asc' },
    take: 1000,
    select: {
      id: true, matchId: true, innings: true, seq: true, overNumber: true, ballNumber: true,
      batsman: true, bowler: true, batterRuns: true, extraRuns: true, extrasType: true,
      isWicket: true, wicketType: true, totalRuns: true, commentary: true, createdAt: true,
    },
  });
  res.json({ balls });
});
