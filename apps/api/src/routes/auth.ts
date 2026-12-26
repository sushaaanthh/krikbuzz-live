import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { AppError } from '../errors/app-error';
import { env } from '../config/env';
import { requireAuth } from '../middleware/auth';
import { createRateLimit } from '../middleware/rate-limit';

export const authRouter = Router();
const authRateLimit = createRateLimit({
  limit: 10,
  windowMs: 60_000,
  key: (request) => request.ip || request.socket.remoteAddress || 'unknown',
  code: 'AUTH_RATE_LIMITED',
  message: 'Too many authentication attempts. Please wait before trying again.',
});

const signupSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(128),
});

function issueToken(user: { id: string; name: string; email: string; role: 'fan' | 'admin' }): string {
  return jwt.sign(
    { name: user.name, email: user.email, role: user.role },
    env.JWT_SECRET,
    { subject: user.id, expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
  );
}

function publicUser(user: { id: string; name: string; email: string; role: 'fan' | 'admin'; createdAt: Date }) {
  return { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt };
}

authRouter.post('/signup', authRateLimit, async (req, res) => {
  const input = signupSchema.parse(req.body);
  const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) {
    throw new AppError('An account with this email already exists.', { statusCode: 409, code: 'EMAIL_ALREADY_REGISTERED' });
  }

  const passwordHash = await bcrypt.hash(input.password, 12);
  const user = await prisma.user.create({
    data: { name: input.name, email: input.email, passwordHash, role: 'fan' },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  });
  const safeUser = publicUser(user as typeof user & { role: 'fan' | 'admin' });
  res.status(201).json({ token: issueToken(safeUser), user: safeUser });
});

authRouter.post('/login', authRateLimit, async (req, res) => {
  const input = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new AppError('Email or password is incorrect.', { statusCode: 401, code: 'INVALID_CREDENTIALS' });
  }
  const safeUser = publicUser(user as typeof user & { role: 'fan' | 'admin' });
  res.status(200).json({ token: issueToken(safeUser), user: safeUser });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  });
  if (!user) throw new AppError('User account was not found.', { statusCode: 404, code: 'USER_NOT_FOUND' });
  res.json({ user });
});
