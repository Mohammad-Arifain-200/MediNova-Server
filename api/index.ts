import type { Express } from 'express';
import { createApiApp } from '../server.ts';

let cachedAppPromise: Promise<Express> | null = null;

export default async function handler(req: Parameters<Express>[0], res: Parameters<Express>[1]) {
  try {
    if (!cachedAppPromise) {
      cachedAppPromise = createApiApp().catch((err) => {
        cachedAppPromise = null;
        throw err;
      });
    }
    const app = await cachedAppPromise;
    return app(req, res);
  } catch (err) {
    console.error('MediNova API serverless init failed:', err);
    res.status(500).json({
      error: 'Server initialization failed.',
      detail: err instanceof Error ? err.message : 'Unknown error',
    });
  }
}
