import express, { type NextFunction, type Request, type Response } from 'express';
import { getDb } from './db.ts';
import { authRouter } from './routes/auth.ts';
import { coreRouter } from './routes/core.ts';
import { extraRouter } from './routes/dashboardAndExcel.ts';

export function createApp() {
  getDb();
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, business: 'Murugan Enterprise, Mumbai' });
  });

  app.use('/api', authRouter);
  app.use('/api', coreRouter);
  app.use('/api', extraRouter);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Server error:', err);
    res.status(500).json({ error: err?.message || 'Unexpected server error.' });
  });

  return app;
}
