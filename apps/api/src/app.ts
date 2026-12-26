import cors from 'cors';
import express, { type Express } from 'express';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './errors/app-error';
import { healthRouter } from './routes/health';
import { authRouter } from './routes/auth';
import { matchesRouter } from './routes/matches';
import { predictionsRouter } from './routes/predictions';
import { chatRouter } from './routes/chat';
import { askRouter } from './routes/ask';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const allowedOrigins = env.CORS_ORIGIN.split(',').map((value) => value.trim().replace(/\/$/, ''));
  app.use(cors({ origin: allowedOrigins, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/matches', predictionsRouter);
  app.use('/api/matches', chatRouter);
  app.use('/api/matches', askRouter);
  app.use('/api/matches', matchesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
