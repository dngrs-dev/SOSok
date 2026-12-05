/**
 * `GET /api/events`: Server-Sent Events so open apps (HQ dashboard, phones
 * online) sync immediately instead of waiting for the next poll.
 *
 *   event: ops        data: {"cursor": 123}
 *   event: broadcast  data: {"seq": 4}
 *
 * Payloads are tiny hints; the data itself still flows through /api/sync.
 */
import type { FastifyInstance } from 'fastify';

const KEEPALIVE_MS = 25_000;

export function registerEvents(app: FastifyInstance): void {
  const clients = new Set<(event: string, data: unknown) => void>();

  app.store.onOpsAdded(() => {
    const cursor = app.store.maxSeq();
    for (const send of clients) send('ops', { cursor });
  });
  app.store.onBroadcastAdded((b) => {
    for (const send of clients) send('broadcast', { seq: b.seq });
  });

  app.get('/api/events', (request, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      'access-control-allow-origin': '*',
    });
    res.write(`retry: 5000\n\n`);
    const send = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    send('hello', { cursor: app.store.maxSeq() });
    clients.add(send);
    const keepalive = setInterval(() => res.write(': keepalive\n\n'), KEEPALIVE_MS);
    const close = () => {
      clearInterval(keepalive);
      clients.delete(send);
    };
    request.raw.on('close', close);
    res.on('close', close);
  });

  app.addHook('onClose', async () => {
    clients.clear();
  });
}
