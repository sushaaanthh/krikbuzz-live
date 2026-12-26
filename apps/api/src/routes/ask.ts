import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { AppError } from '../errors/app-error';
import { classifyMatchQuestion } from '../services/gemini';
import { createRateLimit } from '../middleware/rate-limit';

export const askRouter = Router();
const askRateLimit = createRateLimit({
  limit: 12,
  windowMs: 60_000,
  key: (request) => request.ip || request.socket.remoteAddress || 'unknown',
  code: 'ASK_RATE_LIMITED',
  message: 'Too many match questions. Please wait a moment before asking again.',
});
const askSchema = z.object({ question: z.string().trim().min(3).max(500) });

askRouter.post('/:id/ask', askRateLimit, async (req, res) => {
  const matchId = z.string().min(1).max(100).parse(req.params.id);
  const { question } = askSchema.parse(req.body);
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true, name: true, currentInnings: true } });
  if (!match) throw new AppError('Match not found.', { statusCode: 404, code: 'MATCH_NOT_FOUND' });

  let intent;
  try {
    intent = await classifyMatchQuestion(question);
  } catch (error) {
    console.error('[ai] Ask classification unavailable:', error instanceof Error ? error.message : error);
    throw new AppError('Ask the Match is temporarily unavailable.', { statusCode: 503, code: 'AI_UNAVAILABLE' });
  }
  if (intent === 'unsupported') {
    res.json({ answer: "I can't answer that from the match data currently available." });
    return;
  }

  const balls = await prisma.ball.findMany({
    where: { matchId, innings: match.currentInnings },
    orderBy: { seq: 'asc' },
    select: {
      seq: true, overNumber: true, ballNumber: true, batsman: true, bowler: true,
      batterRuns: true, totalRuns: true, extrasType: true, isWicket: true,
    },
  });
  if (balls.length === 0) {
    res.json({ answer: 'There are no recorded deliveries in this innings yet.' });
    return;
  }

  const totalRuns = balls.reduce((sum, ball) => sum + ball.totalRuns, 0);
  const wickets = balls.filter((ball) => ball.isWicket).length;
  const legalBalls = balls.filter((ball) => ball.extrasType !== 'wide' && ball.extrasType !== 'no_ball').length;
  const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
  const runRate = legalBalls ? (totalRuns / legalBalls * 6).toFixed(2) : '0.00';
  const latest = balls[balls.length - 1]!;

  let answer = "I can't answer that from the match data currently available.";
  switch (intent) {
    case 'score': answer = `${match.name}: ${totalRuns}/${wickets} after ${overs} overs.`; break;
    case 'wickets': answer = `The batting side has lost ${wickets} wicket(s).`; break;
    case 'overs': answer = `${overs} overs have been bowled (legal balls only).`; break;
    case 'run_rate': answer = `The current run rate is ${runRate} runs per over.`; break;
    case 'latest_ball':
      answer = `Latest recorded delivery: ${latest.batsman} scored ${latest.totalRuns} run(s) off ball ${latest.overNumber}.${latest.ballNumber}.`;
      break;
    case 'top_scorer': {
      const scores = new Map<string, number>();
      for (const ball of balls) scores.set(ball.batsman, (scores.get(ball.batsman) ?? 0) + ball.batterRuns);
      const top = [...scores.entries()].sort((a, b) => b[1] - a[1])[0];
      answer = top ? `${top[0]} is the top scorer with ${top[1]} run(s) in the recorded innings.` : 'No batting data is available yet.';
      break;
    }
  }
  res.json({ answer });
});
