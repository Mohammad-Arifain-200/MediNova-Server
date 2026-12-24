import type { Response } from 'express';

export type LiveSyncTopic =
  | 'doctors'
  | 'departments'
  | 'appointments'
  | 'slots'
  | 'payments'
  | 'applications'
  | 'tickets'
  | 'prescriptions'
  | 'users'
  | 'vitals'
  | 'whatsapp'
  | 'all';

const clients = new Set<Response>();

export function subscribeEvents(res: Response): () => void {
  clients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      clients.delete(res);
    }
  }, 25000);

  return () => {
    clearInterval(keepAlive);
    clients.delete(res);
  };
}

export function emitDataChange(topics: LiveSyncTopic | LiveSyncTopic[], detail?: string): void {
  const list = Array.isArray(topics) ? topics : [topics];
  const payload = JSON.stringify({
    topics: list,
    detail: detail ?? '',
    timestamp: new Date().toISOString(),
  });
  const chunk = `event: sync\ndata: ${payload}\n\n`;
  for (const res of clients) {
    try {
      res.write(chunk);
    } catch {
      clients.delete(res);
    }
  }
}
