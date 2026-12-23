import type { Request, Response } from 'express';
import { createApiApp } from '../server/app';

const app = createApiApp({ streamDurationMs: 25000 });

export default function handler(req: Request, res: Response) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/api/index') {
    const route = url.searchParams.get('__cardioRoute');
    url.searchParams.delete('__cardioRoute');
    req.url = '/api/' + (route || '').replace(/^\/+/, '') + url.search;
  }
  return app(req, res);
}
