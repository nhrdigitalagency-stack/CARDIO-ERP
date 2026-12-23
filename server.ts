import express, { type Request } from 'express';
import path from 'path';
import fs from 'fs';
import { getEnvConfig } from './server/config/env';
import { startSupabaseRealtime } from './server/services/supabaseRealtime';
import { startReminderScheduler } from './server/services/reminderScheduler';
import { renderHtmlWithOpenGraph } from './server/services/ogMeta';
import { createApiApp } from './server/app';

const BOT_UA_REGEX = /WhatsApp|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot|TelegramBot|Discordbot|Googlebot|Applebot/i;

function isHtmlSpaRequest(req: Request): boolean {
  if (req.method !== 'GET') return false;
  const p = req.path || '/';
  if (
    p.startsWith('/api') ||
    p.startsWith('/@') ||
    p.startsWith('/src/') ||
    p.startsWith('/node_modules/') ||
    p.startsWith('/assets/')
  ) {
    return false;
  }
  if (path.extname(p)) return false;
  const accept = req.headers.accept || '';
  const ua = req.headers['user-agent'] || '';
  return accept.includes('text/html') || BOT_UA_REGEX.test(ua) || !accept || accept === '*/*';
}

async function bootstrapServer() {
  const cfg = getEnvConfig();
  const app = createApiApp();

  // Frontend serving: Vite middleware in development, static dist/ in production
  const distDir = path.resolve(process.cwd(), 'dist');
  const devIndexHtmlPath = path.resolve(process.cwd(), 'index.html');
  if (!cfg.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get('*', async (req, res, next) => {
      if (!isHtmlSpaRequest(req)) return next();
      try {
        const rawHtml = await fs.promises.readFile(devIndexHtmlPath, 'utf-8');
        const withOg = await renderHtmlWithOpenGraph(rawHtml, req);
        const transformed = await vite.transformIndexHtml(req.originalUrl, withOg);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(transformed);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { index: false }));
    app.get('*', async (req, res, next) => {
      try {
        const prodIndexHtmlPath = path.join(distDir, 'index.html');
        const rawHtml = await fs.promises.readFile(prodIndexHtmlPath, 'utf-8');
        const withOg = await renderHtmlWithOpenGraph(rawHtml, req);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(withOg);
      } catch (err) {
        next(err);
      }
    });
  }

  app.listen(cfg.port, '0.0.0.0', () => {
    console.log(`CARDIO ERP server listening on http://0.0.0.0:${cfg.port}`);
    startSupabaseRealtime();
    startReminderScheduler();
  });
}

bootstrapServer().catch((err) => {
  console.error('Failed to start CARDIO ERP server:', err);
  process.exit(1);
});
