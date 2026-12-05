import { get, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { reportOp } from './testing.js';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c();
});

/** Collect SSE events until `count` named events arrived. */
function readEvents(
  res: IncomingMessage,
  count: number,
): Promise<{ event: string; data: unknown }[]> {
  return new Promise((resolve) => {
    const events: { event: string; data: unknown }[] = [];
    let buffer = '';
    res.setEncoding('utf8');
    res.on('data', (chunk: string) => {
      buffer += chunk;
      let idx: number;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const event = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (event && data) events.push({ event, data: JSON.parse(data) });
        if (events.length >= count) resolve(events);
      }
    });
  });
}

describe('GET /api/events', () => {
  it('notifies listeners about new ops and broadcasts', async () => {
    const app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;

    const res = await new Promise<IncomingMessage>((resolve) =>
      get(`http://127.0.0.1:${port}/api/events`, resolve),
    );
    cleanup.push(async () => {
      res.destroy();
      await app.close();
    });
    expect(res.headers['content-type']).toContain('text/event-stream');

    const events = readEvents(res, 3);
    await new Promise((r) => setTimeout(r, 20));
    app.store.ingest([reportOp('dev-a', 'r1')]);
    app.hq.broadcast('info', 'test');

    expect(await events).toEqual([
      { event: 'hello', data: { cursor: 0 } },
      { event: 'ops', data: { cursor: 1 } },
      { event: 'broadcast', data: { seq: 1 } },
    ]);
  });
});
