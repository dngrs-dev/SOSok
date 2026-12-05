import 'fake-indexeddb/auto';
import { afterEach, expect, it } from 'vitest';
import { buildApp } from '@sosok/server/app';
import { DataCore } from '@/data/core';
import { SosokDB } from '@/data/db';
import { SyncEngine } from '@/data/sync';
import { createQrReceiver, makeQrFrames } from './qr';

let app: Awaited<ReturnType<typeof buildApp>>;
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c();
});

const fetchViaApp: typeof fetch = async (input, init) => {
  const url = new URL(String(input), 'http://hq.local');
  const body = init?.body as string | Uint8Array | undefined;
  const res = await app.inject({
    method: (init?.method ?? 'GET') as 'GET' | 'POST',
    url: url.pathname + url.search,
    headers: init?.headers as Record<string, string> | undefined,
    payload: typeof body === 'string' ? body : body ? Buffer.from(body) : undefined,
  });
  return new Response(res.payload, { status: res.statusCode, headers: res.headers as HeadersInit });
};

/**
 * Every phone is a courier (user requirement): a volunteer with no signal
 * shows a QR code, a resident with signal scans it, and the volunteer's data
 * reaches HQ through the resident's phone, signatures intact.
 */
it('relays an offline volunteer’s data to HQ through a resident’s phone', async () => {
  app = await buildApp({ staffToken: 'secret', verificationWorker: false });
  cleanup.push(() => app.close());
  const volunteer = new DataCore(new SosokDB('relay-volunteer'));
  const resident = new DataCore(new SosokDB('relay-resident'));
  const engine = new SyncEngine(resident, { fetch: fetchViaApp });
  cleanup.push(async () => {
    engine.stop();
    await volunteer.db.delete();
    await resident.db.delete();
  });

  // Offline volunteer: a report and a finished task.
  const report = await volunteer.submitReport({
    category: 'blocked_road',
    severity: 1,
    lat: 52.19,
    lon: 21.02,
  });
  await volunteer.completeTask('task-1');

  // QR: the volunteer's outbox as frames, scanned on the resident's phone.
  const frames = await makeQrFrames(await volunteer.exportOpsSince());
  const accept = createQrReceiver((value) => value);
  let ops: unknown[] | undefined;
  for (const frame of frames) ops = (await accept(frame))?.ops ?? ops;
  const imported = await resident.importOps(ops!, 'qr');
  expect(imported.added).toBe(ops!.length);

  // The resident has signal: one sync carries everything to HQ.
  await engine.syncNow();
  expect(app.store.getRecord('report', report.id)).toBeDefined();
  const relayed = app.store.opsSince(0, 100).ops.filter((o) => o.deviceId === volunteer.deviceId);
  expect(relayed).toHaveLength(ops!.length);
  expect(relayed.every((o) => typeof o.sig === 'string')).toBe(true);
  expect(await resident.db.outbox.count()).toBe(0);
});
