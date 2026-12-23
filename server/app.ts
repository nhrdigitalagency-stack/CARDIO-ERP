import 'express-async-errors';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { authenticateRequest, requireAuth, requireSupabaseConfigured } from './middleware/auth';
import { automatedAuditMiddleware } from './middleware/auditMiddleware';
import { registerSseClient } from './services/eventBus';
import { startSupabaseRealtime } from './services/supabaseRealtime';
import { systemRouter } from './routes/system';
import { authRouter } from './routes/auth';
import { usersRouter } from './routes/users';
import { patientsRouter } from './routes/patients';
import { appointmentsRouter, queueRouter } from './routes/appointments';
import { consultationsRouter } from './routes/consultations';
import { examinationsRouter } from './routes/examinations';
import { followUpsRouter, tasksRouter } from './routes/followUpsAndTasks';
import { documentsRouter, notificationsRouter } from './routes/documentsAndNotifications';
import { guideRouter } from './routes/guide';
import { financeRouter } from './routes/financeAndStats';

export function createApiApp({ streamDurationMs }: { streamDurationMs?: number } = {}) {
  const app = express();

  app.set('trust proxy', 1);

  // Baseline security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '0');
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Attach authenticated user context if valid HttpOnly session cookie exists
  app.use('/api', authenticateRequest);

  // Automated immutable audit trail for every API write action (POST, PATCH, PUT, DELETE)
  app.use('/api', automatedAuditMiddleware);

  // Authenticated real-time synchronization stream (SSE)
  app.get('/api/events', requireSupabaseConfigured, requireAuth, (req, res) => {
    startSupabaseRealtime();
    const cleanup = registerSseClient(res);
    const timeout = streamDurationMs === undefined ? undefined : setTimeout(() => res.end(), streamDurationMs);
    res.once('close', () => {
      clearTimeout(timeout);
      cleanup();
    });
  });

  // API Routes
  app.use('/api/system', systemRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/patients', patientsRouter);
  app.use('/api/appointments', appointmentsRouter);
  app.use('/api/queue', queueRouter);
  app.use('/api/consultations', consultationsRouter);
  app.use('/api/examinations', examinationsRouter);
  app.use('/api/follow-ups', followUpsRouter);
  app.use('/api/tasks', tasksRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/guide', guideRouter);
  app.use('/api', financeRouter);

  // 404 for unknown API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Route API introuvable.' });
  });

  // Safe error handler (never exposes secrets or stack traces to client)
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err?.status === 409) return res.status(409).json({ error: err.message });
    if (err?.message === 'SUPABASE_NOT_CONFIGURED') {
      return res.status(503).json({
        error: 'Base de données Supabase non configurée.',
        code: 'SUPABASE_NOT_CONFIGURED',
      });
    }
    if (err?.message === 'R2_NOT_CONFIGURED') {
      return res.status(503).json({
        error: 'Stockage Cloudflare R2 non configuré. Veuillez renseigner les variables R2_* dans le serveur.',
        code: 'R2_NOT_CONFIGURED',
      });
    }
    if (err?.name === 'MulterError' || err?.message?.includes('Format')) {
      return res.status(400).json({ error: err.message });
    }
    console.error('[SERVER_ERROR]', err?.message || err);
    return res.status(err?.status || 500).json({
      error: 'Une erreur interne est survenue. Veuillez réessayer.',
    });
  });

  return app;
}
