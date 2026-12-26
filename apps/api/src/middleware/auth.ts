import type { RequestHandler } from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { AppError } from '../errors/app-error';
import { env } from '../config/env';

interface AccessTokenPayload extends JwtPayload {
  sub: string;
  name: string;
  email: string;
  role: 'fan' | 'admin';
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(new AppError('A bearer token is required.', { statusCode: 401, code: 'UNAUTHENTICATED' }));
    return;
  }

  try {
    const token = header.slice(7).trim();
    if (!token) throw new Error('Empty token');
    const payload = jwt.verify(token, env.JWT_SECRET) as AccessTokenPayload;
    if (!payload.sub || !payload.email || !payload.name || !['fan', 'admin'].includes(payload.role)) {
      throw new Error('Invalid token claims');
    }
    req.user = { id: payload.sub, name: payload.name, email: payload.email, role: payload.role };
    next();
  } catch {
    next(new AppError('The access token is invalid or expired.', { statusCode: 401, code: 'INVALID_TOKEN' }));
  }
};

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.user) {
    next(new AppError('Authentication is required.', { statusCode: 401, code: 'UNAUTHENTICATED' }));
    return;
  }
  if (req.user.role !== 'admin') {
    next(new AppError('Administrator access is required.', { statusCode: 403, code: 'FORBIDDEN' }));
    return;
  }
  next();
};
