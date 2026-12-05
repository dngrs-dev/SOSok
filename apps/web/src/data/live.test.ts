import 'fake-indexeddb/auto';
import { liveQuery } from 'dexie';
import { afterEach, expect, it } from 'vitest';
import type { Resource } from '@sosok/shared';
import { DataCore } from './core.js';
import { SosokDB } from './db.js';

let core: DataCore;
afterEach(async () => core?.db.delete());

const water: Resource = {
  id: 'osm:node/1',
  type: 'water',
  name: 'Studnia',
  lat: 52.2,
  lon: 21,
  status: 'unknown',
  statusConfirmedAt: 0,
  confirmations: [],
  source: 'osm',
};

/** Values a live query emits while `act` runs. */
async function emissions<T>(query: () => Promise<T>, act: () => Promise<void>): Promise<T[]> {
  const seen: T[] = [];
  const sub = liveQuery(query).subscribe((v) => seen.push(v));
  await new Promise((r) => setTimeout(r, 50));
  await act();
  await new Promise((r) => setTimeout(r, 100));
  sub.unsubscribe();
  return seen;
}

it('hook queries re-run when resources are seeded on first start', async () => {
  core = new DataCore(new SosokDB('live-seed'));
  const seen = await emissions(
    () => core.liveQuery((db) => db.resources.toArray()),
    () => core.seedResources([water]),
  );
  expect(seen.at(0)).toEqual([]);
  expect(seen.at(-1)).toEqual([water]);
});

it('hook queries re-run when a local action changes data', async () => {
  core = new DataCore(new SosokDB('live-action'));
  await core.seedResources([water]);
  const seen = await emissions(
    () => core.liveQuery((db) => db.resources.get(water.id)),
    () => core.updateResourceStatus(water.id, 'empty'),
  );
  expect(seen.at(-1)?.status).toBe('empty');
});

it('queries that need the device id work on a brand-new install', async () => {
  core = new DataCore(new SosokDB('live-identity'));
  const seen = await emissions(
    () =>
      core.liveQuery(async (db) => {
        const me = await core.liveDeviceId();
        return me ? db.reports.where('deviceId').equals(me).count() : -1;
      }),
    async () => {
      await core.submitReport({ category: 'no_water', severity: 1, lat: 52.2, lon: 21 });
    },
  );
  expect(seen.at(-1)).toBe(1);
});

it('queries that need the device id stay reactive after the identity is cached', async () => {
  core = new DataCore(new SosokDB('live-identity-cached'));
  await core.init();
  await core.submitReport({ category: 'no_water', severity: 1, lat: 52.2, lon: 21 });
  const seen = await emissions(
    () =>
      core.liveQuery(async (db) => {
        const me = await core.liveDeviceId();
        if (!me) return -1;
        await db.reports.where('deviceId').equals(me).count();
        return db.outbox.count();
      }),
    // What the sync engine does once HQ accepted the op.
    () => core.db.outbox.clear(),
  );
  expect(seen.at(0)).toBe(1);
  expect(seen.at(-1)).toBe(0);
});
