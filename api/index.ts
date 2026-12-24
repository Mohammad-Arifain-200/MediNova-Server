import type { Express } from 'express';
import { createApiApp } from '../server.ts';

let cachedApp: Express | null = null;

export default async function handler(req: Parameters<Express>[0], res: Parameters<Express>[1]) {
  if (!cachedApp) {
    cachedApp = await createApiApp();
  }
  return cachedApp(req, res);
}
