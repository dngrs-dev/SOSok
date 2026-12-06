import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';

const POI = resolve(import.meta.dirname, '../../../web/public/data/poi.geojson');

async function app() {
  return buildApp({ poiPath: POI, staffToken: 'demo', verificationWorker: { intervalMs: 0 } });
}

const STAFF = { 'x-staff-token': 'demo' };

describe('POST /api/demo/reset', () => {
  it('is staff only', async () => {
    const server = await app();
    const res = await server.inject({ method: 'POST', url: '/api/demo/reset' });
    expect(res.statusCode).toBe(401);
    await server.close();
  });

  it('loads 200 reports as 36 incidents, with tasks, volunteers and an announcement', async () => {
    const server = await app();
    const res = await server.inject({ method: 'POST', url: '/api/demo/reset', headers: STAFF });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ reports: 200, incidents: 36, volunteers: 4 });

    const incidents = (server.verification.read().previousIncidents ?? []).filter(
      (i) => i.reportIds.length,
    );
    expect(incidents).toHaveLength(36);
    expect(incidents.filter((i) => i.manualStatus === 'confirmed')).toHaveLength(7);
    expect(incidents.filter((i) => i.status === 'resolved')).toHaveLength(1);
    const tasks = server.store.listRecords('task');
    expect(tasks).toHaveLength(4);
    expect(server.store.availableVolunteers()).toHaveLength(4);
    const water = (server.verification.read().resources ?? []).filter((r) => r.type === 'water');
    expect(water.filter((r) => r.status === 'ok')).toHaveLength(5);
    expect(server.store.broadcastsSince(0)).toHaveLength(1);
    await server.close();
  });

  it('gives the same state again, keeps the HQ key and moves seqs forward', async () => {
    const server = await app();
    const key = server.hq.publicKey;
    const first = (
      await server.inject({ method: 'POST', url: '/api/demo/reset', headers: STAFF })
    ).json();
    const cursor = server.store.maxSeq();
    const seq = server.store.broadcastsSince(0)[0]!.seq;
    const second = (
      await server.inject({ method: 'POST', url: '/api/demo/reset', headers: STAFF })
    ).json();

    expect(second).toMatchObject({ reports: 200, incidents: 36 });
    expect(second.epoch).not.toBe(first.epoch);
    expect(server.hq.publicKey).toBe(key);
    expect(server.store.countOps()).toBeLessThan(cursor + 1);
    // A phone that synced up to the old cursor still gets the new data.
    expect(server.store.opsSince(cursor, 1000).ops.length).toBeGreaterThan(200);
    expect(server.store.broadcastsSince(seq)).toHaveLength(1);
    expect(server.store.listRecords('report')).toHaveLength(200);

    const sync = await server.inject({
      method: 'POST',
      url: '/api/sync',
      payload: { deviceId: 'phone-1234', cursor, ops: [] },
    });
    expect(sync.json().dataset).toBe(second.epoch);
    await server.close();
  });
});
