import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { AppError } from '../errors/app-error';
import { requireAuth } from '../middleware/auth';
import { moderateChatText } from '../services/gemini';
import { broadcastChat } from '../realtime/websocket';

export const chatRouter = Router();
const messageSchema = z.object({ text: z.string().trim().min(1).max(500) });
const messageTimes = new Map<string, number[]>();

function enforceRateLimit(userId: string): void {
  const now = Date.now();
  const recent = (messageTimes.get(userId) ?? []).filter((timestamp) => now - timestamp < 10_000);
  if (recent.length >= 5) {
    throw new AppError('You are sending messages too quickly. Try again shortly.', { statusCode: 429, code: 'CHAT_RATE_LIMITED' });
  }
  recent.push(now);
  messageTimes.set(userId, recent);
}

chatRouter.post('/:id/chat', requireAuth, async (req, res) => {
  const matchId = z.string().min(1).max(100).parse(req.params.id);
  const { text } = messageSchema.parse(req.body);
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
  if (!match) throw new AppError('Match not found.', { statusCode: 404, code: 'MATCH_NOT_FOUND' });

  enforceRateLimit(req.user!.id);
  let moderation: { allowed: boolean; reason?: string };
  try {
    moderation = await moderateChatText(text);
  } catch (error) {
    console.error('[ai] Chat moderation unavailable:', error instanceof Error ? error.message : error);
    throw new AppError('Chat moderation is temporarily unavailable. Please try again.', { statusCode: 503, code: 'MODERATION_UNAVAILABLE' });
  }
  if (!moderation.allowed) {
    throw new AppError('Your message was blocked by chat moderation.', {
      statusCode: 422, code: 'CHAT_MESSAGE_BLOCKED',
      details: { reason: moderation.reason ?? 'Community guidelines' },
    });
  }

  const message = await prisma.chatMessage.create({
    data: { matchId, userId: req.user!.id, text },
    select: { id: true, matchId: true, text: true, createdAt: true, user: { select: { id: true, name: true } } },
  });
  broadcastChat(matchId, message as unknown as Record<string, unknown>);
  res.status(201).json({ message });
});

chatRouter.get('/:id/chat', async (req, res) => {
  const matchId = z.string().min(1).max(100).parse(req.params.id);
  const limit = z.coerce.number().int().min(1).max(100).default(50).parse(req.query.limit ?? 50);
  const messages = await prisma.chatMessage.findMany({
    where: { matchId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: { id: true, matchId: true, text: true, createdAt: true, user: { select: { id: true, name: true } } },
  });
  res.json({ messages: messages.reverse() });
});
