import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { AppError } from '../errors/app-error';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { simulateBallNow } from '../services/ball-simulator';

export const matchesRouter = Router();
const sinceSchema = z.coerce.number().int().min(0).default(0);

matchesRouter.get('/', async (_req, res) => {
  const matches = await prisma.match.findMany({
    orderBy: { createdAt: 'desc' }, take: 100,
    select: { id: true, name: true, status: true, currentInnings: true, createdAt: true },
  });
  res.json({ matches });
});

matchesRouter.get('/:id/scorecard', async (req, res) => {
  const matchId = z.string().min(1).max(100).parse(req.params.id);
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw new AppError('Match not found.', { statusCode: 404, code: 'MATCH_NOT_FOUND' });
  const balls = await prisma.ball.findMany({
    where: { matchId }, orderBy: { seq: 'asc' },
    select: { innings: true, totalRuns: true, batterRuns: true, extrasType: true, isWicket: true, overNumber: true, ballNumber: true },
  });
  const innings = [...new Set(balls.map((ball) => ball.innings))].sort((a, b) => a - b).map((number) => {
    const deliveries = balls.filter((ball) => ball.innings === number);
    const runs = deliveries.reduce((sum, ball) => sum + ball.totalRuns, 0);
    const wickets = deliveries.filter((ball) => ball.isWicket).length;
    const legalBalls = deliveries.filter((ball) => ball.extrasType !== 'wide' && ball.extrasType !== 'no_ball').length;
    return {
      innings: number, runs, wickets, legalBalls,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      runRate: legalBalls ? Number((runs / legalBalls * 6).toFixed(2)) : 0,
    };
  });
  res.json({ match: { id: match.id, name: match.name, status: match.status, currentInnings: match.currentInnings }, innings });
});

matchesRouter.get('/:id/balls', async (req, res) => {
  const matchId = z.string().min(1).max(100).parse(req.params.id);
  const since = sinceSchema.parse(req.query.since ?? 0);
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
  if (!match) throw new AppError('Match not found.', { statusCode: 404, code: 'MATCH_NOT_FOUND' });
  const balls = await prisma.ball.findMany({
    where: { matchId, seq: { gt: since } }, orderBy: { seq: 'asc' }, take: 1000,
    select: {
      id: true, matchId: true, innings: true, seq: true, overNumber: true, ballNumber: true,
      batsman: true, bowler: true, batterRuns: true, extraRuns: true, extrasType: true,
      isWicket: true, wicketType: true, totalRuns: true, commentary: true, createdAt: true,
    },
  });
  res.json({ balls });
});

matchesRouter.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
  const matchId = z.string().min(1).max(100).parse(req.params.id);
  if (matchId !== 'demo') throw new AppError('Manual simulation is only available for the demo match.', { statusCode: 400, code: 'SIMULATION_UNAVAILABLE' });
  try {
    const ball = await simulateBallNow();
    res.status(201).json({ ball });
  } catch (error) {
    throw new AppError(error instanceof Error ? error.message : 'Simulation failed.', { statusCode: 409, code: 'SIMULATION_CONFLICT' });
  }
});
