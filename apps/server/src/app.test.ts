import { gzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  decodeEter,
  deviceIdFromPublicKey,
  generateDeviceKeys,
  signVolunteerPresence,
  fromBase64,
  HlcClock,
  parseHlc,
  incidentDecisionOp,
  type Op,
  type SyncResponse,
} from '@sosok/shared';
import { buildApp } from './app.js';
import { reportOp } from './testing.js';

let app: FastifyInstance;
afterEach(async () => app?.close());

async function sync(body: unknown, headers: Record<string, string> = {}) {
  return app.inject({ method: 'POST', url: '/api/sync', payload: body as object, headers });
}

describe('server api', () => {
  it('lists signed opt-ins for staff and ignores stale registration replays', async () => {
    app = await buildApp({ staffToken: 'secret' });
    const keys = generateDeviceKeys();
    const deviceId = deviceIdFromPublicKey(keys.publicKey);
    const clock = new HlcClock(deviceId);
    const active = signVolunteerPresence({ hlc: clock.next(), available: true }, keys);
    const inactive = signVolunteerPresence({ hlc: clock.next(), available: false }, keys);
    const register = (volunteerPresence: typeof active) =>
      sync({ deviceId, publicKey: keys.publicKey, cursor: 0, ops: [], volunteerPresence });
    const roster = () =>
      app.inject({ url: '/api/volunteers', headers: { 'x-staff-token': 'secret' } });
    expect((await register({ ...active, available: false })).statusCode).toBe(400);
    expect((await register(active)).json()).toMatchObject({ volunteerPresenceHlc: active.hlc });
    expect((await app.inject({ url: '/api/volunteers' })).statusCode).toBe(401);
    expect((await roster()).json()).toEqual({
      volunteers: [{ deviceId, at: parseHlc(active.hlc).wall }],
    });

    expect((await register(inactive)).statusCode).toBe(200);
    expect((await register(active)).statusCode).toBe(200);
    expect((await roster()).json()).toEqual({ volunteers: [] });
  });

  it('lists the name and approximate position a volunteer shared', async () => {
    app = await buildApp({ staffToken: 'secret' });
    const keys = generateDeviceKeys();
    const deviceId = deviceIdFromPublicKey(keys.publicKey);
    const clock = new HlcClock(deviceId);
    const presence = signVolunteerPresence(
      { hlc: clock.next(), available: true, lat: 52.194, lon: 21.034, name: 'Anna' },
      keys,
    );
    const res = await sync({
      deviceId,
      publicKey: keys.publicKey,
      cursor: 0,
      ops: [],
      volunteerPresence: presence,
    });
    expect(res.statusCode).toBe(200);
    const roster = await app.inject({
      url: '/api/volunteers',
      headers: { 'x-staff-token': 'secret' },
    });
    expect(roster.json()).toEqual({
      volunteers: [
        { deviceId, name: 'Anna', lat: 52.194, lon: 21.034, at: parseHlc(presence.hlc).wall },
      ],
    });
    // A forged name fails the signature check.
    const forged = { ...presence, hlc: clock.next(), name: 'Admin' };
    expect(
      (
        await sync({
          deviceId,
          publicKey: keys.publicKey,
          cursor: 0,
          ops: [],
          volunteerPresence: forged,
        })
      ).statusCode,
    ).toBe(400);
  });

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

describe('staff-only ops (PLAN.md §5.2)', () => {
  function decision(deviceId: string, opId: string): Op {
    const clock = new HlcClock(deviceId, undefined, () => 1_764_940_800_000);
    return {
      ...incidentDecisionOp(
        { deviceId, nextHlc: () => clock.next(), newId: () => opId },
        'inc-1',
        'false_alarm',
      ),
    };
  }

  it('rejects a decision from a resident and accepts it from a staff device', async () => {
    app = await buildApp({ staffToken: 'secret' });
    const fake = decision('resident', 'fake');
    const res = (await sync({ deviceId: 'resident', cursor: 0, ops: [fake] })).json<SyncResponse>();
    expect(res.rejected).toEqual([{ opId: 'fake', reason: 'staff only' }]);

    const real = decision('laptop', 'real');
    const ok = (
      await sync({ deviceId: 'laptop', cursor: 0, ops: [real] }, { 'x-staff-token': 'secret' })
    ).json<SyncResponse>();
    expect(ok.accepted).toEqual(['real']);

    // Once registered, the laptop's later decisions also pass when a phone relays them.
    const relayed = decision('laptop', 'relayed');
    const viaPhone = (
      await sync({ deviceId: 'resident', cursor: 0, ops: [relayed] })
    ).json<SyncResponse>();
    expect(viaPhone.accepted).toEqual(['relayed']);
  });

  it('tells the dashboard whether its staff key works', async () => {
    app = await buildApp({ staffToken: 'secret' });
    expect((await app.inject({ url: '/api/staff' })).json()).toEqual({
      required: true,
      staff: false,
    });
    expect(
      (await app.inject({ url: '/api/staff', headers: { 'x-staff-token': 'secret' } })).json(),
    ).toEqual({ required: true, staff: true });
  });

  it('allows everything without a staff token (development)', async () => {
    app = await buildApp();
    const res = (
      await sync({ deviceId: 'resident', cursor: 0, ops: [decision('resident', 'dev')] })
    ).json<SyncResponse>();
    expect(res.accepted).toEqual(['dev']);
  });
});

describe('Eter sound packets (PLAN.md F5)', () => {
  it('serves a signed packet that only the HQ key verifies', async () => {
    app = await buildApp();
    const created = await app.inject({
      method: 'POST',
      url: '/api/broadcast',
      payload: { kind: 'alert', payload: { message: 'Woda wróciła: Puławska 120' } },
    });
    const { seq } = created.json<{ seq: number }>();
    const res = await app.inject({ url: `/api/broadcasts/${seq}/eter` });
    expect(res.statusCode).toBe(200);
    const packet = fromBase64(res.json<{ packet: string }>().packet);
    expect(packet.length).toBeLessThanOrEqual(140);
    expect(decodeEter(packet, app.hq.publicKey)).toEqual({
      seq,
      kind: 'alert',
      text: 'Woda wróciła: Puławska 120',
    });
    expect((await app.inject({ url: '/api/broadcasts/999/eter' })).statusCode).toBe(404);
  });
});
