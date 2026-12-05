import { gzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { SyncResponse } from '@sosok/shared';
import { buildApp } from './app.js';
import { reportOp } from './testing.js';

let app: FastifyInstance;
afterEach(async () => app?.close());

async function sync(body: unknown, headers: Record<string, string> = {}) {
  return app.inject({ method: 'POST', url: '/api/sync', payload: body as object, headers });
}

describe('server api', () => {
  it('GET /api/health', async () => {
    app = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true });
  });

  it('POST /api/sync exchanges ops between two devices', async () => {
    app = await buildApp();
    const a = reportOp('dev-a', 'r-a');
    const b = reportOp('dev-b', 'r-b');

    const ra = (await sync({ deviceId: 'dev-a', cursor: 0, ops: [a] })).json<SyncResponse>();
    expect(ra.accepted).toEqual([a.opId]);
    expect(ra.ops).toEqual([]); // own ops are not echoed back

    const rb = (await sync({ deviceId: 'dev-b', cursor: 0, ops: [b] })).json<SyncResponse>();
    expect(rb.ops).toEqual([a]);

    const ra2 = (
      await sync({ deviceId: 'dev-a', cursor: ra.cursor, ops: [] })
    ).json<SyncResponse>();
    expect(ra2.ops).toEqual([b]);
    expect(ra2.more).toBe(false);
  });

  it('is idempotent for replayed batches', async () => {
    app = await buildApp();
    const a = reportOp('dev-a', 'r-a');
    await sync({ deviceId: 'dev-a', cursor: 0, ops: [a] });
    const again = (await sync({ deviceId: 'dev-a', cursor: 0, ops: [a] })).json<SyncResponse>();
    expect(again.accepted).toEqual([a.opId]);
    expect(app.store.countOps()).toBe(1);
  });

  it('paginates with more=true', async () => {
    app = await buildApp({ pageSize: 2 });
    const ops = [1, 2, 3].map((i) => reportOp('dev-a', `r${i}`));
    await sync({ deviceId: 'dev-a', cursor: 0, ops });
    const p1 = (await sync({ deviceId: 'dev-b', cursor: 0, ops: [] })).json<SyncResponse>();
    expect(p1).toMatchObject({ more: true });
    expect(p1.ops).toHaveLength(2);
    const p2 = (await sync({ deviceId: 'dev-b', cursor: p1.cursor, ops: [] })).json<SyncResponse>();
    expect(p2).toMatchObject({ more: false });
    expect(p2.ops).toHaveLength(1);
  });

  it('rejects invalid ops individually and bad requests entirely', async () => {
    app = await buildApp();
    const good = reportOp('dev-a', 'ok');
    const bad = { ...reportOp('dev-a', 'bad'), kind: 'lww' };
    const res = (
      await sync({ deviceId: 'dev-a', cursor: 0, ops: [good, bad] })
    ).json<SyncResponse>();
    expect(res.accepted).toEqual([good.opId]);
    expect(res.rejected).toEqual([{ opId: bad.opId, reason: 'reports are append-only' }]);
    expect((await sync({ deviceId: 'x', cursor: 0, ops: [] })).statusCode).toBe(400);
  });

  it('rejects batches over 32 KB', async () => {
    app = await buildApp();
    const ops = Array.from({ length: 200 }, (_, i) => reportOp('dev-a', `r${i}`));
    expect((await sync({ deviceId: 'dev-a', cursor: 0, ops })).statusCode).toBe(413);
  });

  it('accepts gzip-compressed request bodies', async () => {
    app = await buildApp();
    const a = reportOp('dev-a', 'gz');
    const res = await app.inject({
      method: 'POST',
      url: '/api/sync',
      payload: gzipSync(JSON.stringify({ deviceId: 'dev-a', cursor: 0, ops: [a] })),
      headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<SyncResponse>().accepted).toEqual([a.opId]);
  });
});

describe('signatures', () => {
  it('requires valid signatures from devices with a known key', async () => {
    const { deviceIdFromPublicKey, generateDeviceKeys, signOp } = await import('@sosok/shared');
    app = await buildApp();
    const keys = generateDeviceKeys();
    const deviceId = deviceIdFromPublicKey(keys.publicKey);
    const signed = signOp(reportOp(deviceId, 'r1'), keys);
    const unsigned = reportOp(deviceId, 'r2');
    const forged = { ...signOp(reportOp(deviceId, 'r3'), keys), priority: 0 };

    const res = (
      await sync({
        deviceId,
        cursor: 0,
        publicKey: keys.publicKey,
        ops: [signed, unsigned, forged],
      })
    ).json<SyncResponse>();
    expect(res.accepted).toEqual([signed.opId]);
    expect(res.rejected.map((r) => r.reason)).toEqual(['invalid signature', 'invalid signature']);
  });

  it('rejects a public key that does not match the deviceId', async () => {
    const { generateDeviceKeys } = await import('@sosok/shared');
    app = await buildApp();
    const res = await sync({
      deviceId: 'dev-a',
      cursor: 0,
      ops: [],
      publicKey: generateDeviceKeys().publicKey,
    });
    expect(res.statusCode).toBe(400);
  });

  it('accepts unsigned ops relayed for devices it does not know', async () => {
    app = await buildApp();
    const relayed = reportOp('dev-unknown', 'r1');
    const res = (
      await sync({ deviceId: 'dev-courier', cursor: 0, ops: [relayed] })
    ).json<SyncResponse>();
    expect(res.accepted).toEqual([relayed.opId]);
  });
});
