import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '@sosok/server/app';
import { projectResource, type Resource } from '@sosok/shared';
import { DataCore } from './core.js';
import { SosokDB } from './db.js';
import { SyncEngine } from './sync.js';

let n = 0;
let app: Awaited<ReturnType<typeof buildApp>>;
/** These tests count ops; the verification worker would add incident ops. */
const NO_WORKER = { verificationWorker: false } as const;
let online = true;
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  online = true;
  for (const c of cleanup.splice(0)) await c();
});

/** `fetch` routed into the Fastify app; throws like a dead network when offline. */
const fetchViaApp: typeof fetch = async (input, init) => {
  if (!online) throw new TypeError('Failed to fetch');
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

function phone() {
  const core = new DataCore(new SosokDB(`sync-${++n}`));
  const engine = new SyncEngine(core, { fetch: fetchViaApp, gzipThreshold: 200 });
  cleanup.push(async () => {
    engine.stop();
    await core.db.delete();
  });
  return { core, engine };
}

const water: Resource = {
  id: 'osm:node/42',
  type: 'shelter',
  name: 'Szkoła nr 1',
  lat: 52.19,
  lon: 21.02,
  status: 'ok',
  statusConfirmedAt: 0,
  confirmations: [],
  occupancy: 0,
  capacity: 200,
  source: 'osm',
};

async function serverResource(): Promise<Resource | undefined> {
  const rec = app.store.getRecord('resource', water.id);
  return rec && projectResource(rec, water);
}

describe('SyncEngine with the real server', () => {
  it('registers an offline opt-in after reconnect and accepts a targeted task', async () => {
    app = await buildApp({ ...NO_WORKER, staffToken: 'staff-test' });
    cleanup.push(() => app.close());
    const volunteer = phone();
    const staff = phone();
    staff.engine.setStaffToken('staff-test');
    online = false;
    await volunteer.core.setVolunteerAvailable(true);
    await volunteer.engine.syncNow();
    expect(app.store.availableVolunteers()).toEqual([]);

    online = true;
    await volunteer.engine.syncNow();
    expect(app.store.availableVolunteers()).toEqual([volunteer.core.deviceId]);
    const task = await staff.core.createTask({
      title: 'Deliver water',
      priority: 2,
      assigneeDeviceId: volunteer.core.deviceId,
    });
    await staff.engine.syncNow();
    await volunteer.engine.syncNow();
    expect(await volunteer.core.db.tasks.get(task.id)).toMatchObject({
      assigneeDeviceId: volunteer.core.deviceId,
    });

    await volunteer.core.setVolunteerAvailable(false);
    await volunteer.engine.syncNow();
    expect(app.store.availableVolunteers()).toEqual([]);
  });

  it('two offline phones converge with each other and the server', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const a = phone();
    const b = phone();
    await a.core.seedResources([water]);
    await b.core.seedResources([water]);

    // Offline: both phones change the same shelter.
    online = false;
    await a.core.changeOccupancy(water.id, 5);
    await b.core.changeOccupancy(water.id, 5);
    await a.core.updateResourceStatus(water.id, 'queue');
    await b.core.updateResourceStatus(water.id, 'closed');
    await a.core.submitReport({ category: 'sos_trapped', severity: 3, lat: 52.19, lon: 21.02 });
    await a.engine.syncNow();
    expect(a.engine.getStatus()).toMatchObject({ connection: 'offline', queued: 5 });

    // Network is back.
    online = true;
    await a.engine.syncNow();
    await b.engine.syncNow();
    await a.engine.syncNow();

    const ra = await a.core.db.resources.get(water.id);
    const rb = await b.core.db.resources.get(water.id);
    expect(ra).toEqual(rb);
    expect(ra).toEqual(await serverResource());
    expect(ra!.occupancy).toBe(10);
    expect(await a.core.db.reports.count()).toBe(1);
    expect(await b.core.db.reports.count()).toBe(1);
    expect(a.engine.getStatus()).toMatchObject({ connection: 'online', queued: 0 });
    expect(b.engine.getStatus()).toMatchObject({ connection: 'online', queued: 0 });
  });

  it('drains a large outbox in ≤ 32 KB batches, SOS first, with paging', async () => {
    app = await buildApp({ ...NO_WORKER, pageSize: 25 });
    cleanup.push(() => app.close());
    const a = phone();
    const b = phone();
    online = false;
    for (let i = 0; i < 120; i++) {
      await a.core.submitReport({
        category: 'no_power',
        severity: 1,
        lat: 52.2,
        lon: 21,
        text: `report ${i} `.padEnd(120, '.'),
      });
    }
    const sos = await a.core.submitReport({
      category: 'sos_medical',
      severity: 3,
      lat: 52.2,
      lon: 21,
    });
    online = true;

    await a.engine.syncNow();
    expect(app.store.countOps()).toBe(121);
    // The SOS was created last but reached the server first.
    expect(app.store.opsSince(0, 1).ops[0]!.entityId).toBe(sos.id);

    await b.engine.syncNow();
    expect(await b.core.db.reports.count()).toBe(121);
    expect(b.engine.getStatus().queued).toBe(0);
  });

  it('a courier forwards ops received over QR to HQ', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const resident = phone();
    const courier = phone();
    online = false;
    const report = await resident.core.submitReport({
      category: 'flood',
      severity: 2,
      lat: 52.2,
      lon: 21,
    });
    await courier.core.importOps(await resident.core.exportOpsSince(), 'qr');
    online = true;
    await courier.engine.syncNow();
    expect(app.store.getRecord('report', report.id)).toBeDefined();
  });

  it('stays usable while the server is down and recovers', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const a = phone();
    online = false;
    await a.core.submitReport({ category: 'fire', severity: 2, lat: 52.2, lon: 21 });
    await a.engine.syncNow();
    expect(a.engine.getStatus().lastError).toBeTruthy();
    online = true;
    await a.engine.syncNow(); // pings /api/health first, then syncs
    expect(a.engine.getStatus()).toMatchObject({ connection: 'online', queued: 0 });
    expect(a.engine.getStatus().lastError).toBeUndefined();
  });

  it('test offline keeps reports on the phone until it is switched off', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const a = phone();
    const requests = vi.fn(fetchViaApp);
    const engine = new SyncEngine(a.core, { fetch: requests });
    cleanup.push(async () => engine.stop());
    engine.setTestOffline(true);
    await a.core.submitReport({ category: 'fire', severity: 2, lat: 52.2, lon: 21 });
    await engine.syncNow();
    expect(requests).not.toHaveBeenCalled();
    expect(engine.getStatus()).toMatchObject({ connection: 'offline', testOffline: true });
    expect(app.store.countOps()).toBe(0);

    engine.setTestOffline(false);
    await engine.syncNow();
    expect(engine.getStatus()).toMatchObject({ connection: 'online', queued: 0 });
    expect(app.store.countOps()).toBe(1);
  });
});

describe('broadcasts', () => {
  it('phones pin the HQ key and receive verified broadcasts', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const a = phone();
    await a.engine.syncNow();
    expect((await a.core.getHq())?.publicKey).toBe(app.hq.publicKey);

    const b = app.hq.broadcast('alert', { text: 'Woda wróciła na Mokotowie' });
    await a.engine.syncNow();
    expect(await a.core.db.broadcasts.get(b.id)).toMatchObject({ seq: 1, channel: 'net' });
    expect(await a.core.importBroadcast(b, 'sound')).toBe('duplicate');
  });

  it('rejects forged broadcasts (e.g. over the sound channel)', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const a = phone();
    await a.engine.syncNow();
    const real = app.hq.broadcast('info', 'ok');
    const forged = { ...real, id: 'forged', payload: 'Ewakuacja! (fake)' };
    expect(await a.core.importBroadcast(forged, 'sound')).toBe('rejected');
    expect(await a.core.importBroadcast({ junk: true }, 'sound')).toBe('rejected');
  });
});

describe('live updates', () => {
  it('syncs when the server hints at new ops', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const listeners = new Map<string, (e: { data: string }) => void>();
    let opened = 0;
    const core = new DataCore(new SosokDB(`sync-${++n}`));
    const engine = new SyncEngine(core, {
      fetch: fetchViaApp,
      intervalMs: 60_000,
      eventSource: () => {
        opened += 1;
        return { addEventListener: (t, l) => listeners.set(t, l), close: () => undefined };
      },
    });
    cleanup.push(async () => {
      engine.stop();
      await core.db.delete();
    });
    engine.start();
    await engine.syncNow();
    expect(opened).toBe(1);

    const other = phone();
    await other.core.submitReport({ category: 'fire', severity: 2, lat: 52.2, lon: 21 });
    await other.engine.syncNow();

    expect(await core.db.reports.count()).toBe(0);
    // No explicit sync: the SSE hint alone must pull the new report.
    listeners.get('ops')!({ data: JSON.stringify({ cursor: app.store.maxSeq() }) });
    await vi.waitFor(async () => expect(await core.db.reports.count()).toBe(1));
  });

  it('polls faster when a proxy buffers the live stream', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const listeners = new Map<string, (e: { data: string }) => void>();
    const core = new DataCore(new SosokDB(`sync-${++n}`));
    const engine = new SyncEngine(core, {
      fetch: fetchViaApp,
      intervalMs: 15_000,
      liveTimeoutMs: 20,
      bufferedPollMs: 5_000,
      // Like a Cloudflare quick tunnel: the stream opens, nothing arrives.
      eventSource: () => ({
        addEventListener: (t, l) => listeners.set(t, l),
        close: () => undefined,
      }),
    });
    cleanup.push(async () => {
      engine.stop();
      await core.db.delete();
    });
    engine.start();
    await engine.syncNow();
    expect(engine.pollInterval()).toBe(15_000);
    await new Promise((r) => setTimeout(r, 50));
    expect(engine.pollInterval()).toBe(5_000);

    // The greeting gets through after all: back to the normal interval.
    listeners.get('hello')?.({ data: '{"cursor":0}' });
    expect(engine.pollInterval()).toBe(15_000);

    // Battery saver (no live stream) keeps its long interval.
    engine.setLive(false);
    engine.setInterval(300_000);
    expect(engine.pollInterval()).toBe(300_000);
  });
});

describe('photos and battery saver (PLAN.md F4, F9)', () => {
  const photo = 'data:image/jpeg;base64,AAAA';

  it('sends the report first and holds its photo while photos are not allowed', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const a = phone();
    let photosAllowed = false;
    a.engine.setPhotoPolicy(() => photosAllowed, true);
    const report = await a.core.submitReport({
      category: 'flood',
      severity: 2,
      lat: 52.2,
      lon: 21,
      photoThumb: photo,
    });
    await a.engine.syncNow();
    expect(app.store.countOps()).toBe(1); // the report, no photo yet
    expect(await a.engine.refreshQueued()).toBe(0); // a held photo is not "waiting"
    expect(await a.core.db.outbox.count()).toBe(1);

    photosAllowed = true;
    await a.engine.syncNow();
    expect(app.store.countOps()).toBe(2);
    const rec = app.store.getRecord('report', report.id);
    expect(rec?.fields['photoThumb']).toMatchObject({ v: photo });
  });

  it('leaves photos out of downloads in low data mode', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const author = phone();
    await author.core.submitReport({
      category: 'fire',
      severity: 3,
      lat: 52.2,
      lon: 21,
      photoThumb: photo,
    });
    await author.engine.syncNow();
    const reader = phone();
    reader.engine.setPhotoPolicy(() => false, true);
    await reader.engine.syncNow();
    const reports = await reader.core.db.reports.toArray();
    expect(reports).toHaveLength(1);
    expect(reports[0]!.photoThumb).toBeUndefined();
  });

  it('batches uploads in battery saver mode but sends an SOS at once', async () => {
    app = await buildApp(NO_WORKER);
    cleanup.push(() => app.close());
    const a = phone();
    a.engine.setBatchUploads(true);
    a.engine.start();
    await a.engine.syncNow();
    const sync = vi.spyOn(a.engine, 'syncNow');
    await a.core.updateResourceStatus(water.id, 'empty');
    a.engine.nudge();
    await new Promise((r) => setTimeout(r, 50));
    expect(sync).not.toHaveBeenCalled();
    await a.core.submitReport({ category: 'sos_trapped', severity: 3, lat: 52.2, lon: 21 });
    a.engine.nudge();
    await new Promise((r) => setTimeout(r, 50));
    expect(sync).toHaveBeenCalled();
  });
});

describe('server that lost its database', () => {
  it('phones drop their copy and download the new data set', async () => {
    // Same HQ key on both servers (HQ_SEED), as on a host without a disk.
    const hqSeed = Buffer.alloc(32, 7).toString('base64');
    app = await buildApp({ ...NO_WORKER, hqSeed });
    const first = app;
    cleanup.push(() => first.close());
    const resident = phone();
    await resident.core.submitReport({ category: 'no_water', severity: 1, lat: 52.2, lon: 21 });
    await resident.engine.syncNow();
    const hq = await resident.core.getHq();
    expect(await resident.core.db.getMeta('sync.dataset')).toBe(app.store.datasetEpoch());

    // Restart with an empty database: op numbers start from 1 again.
    app = await buildApp({ ...NO_WORKER, hqSeed });
    const second = app;
    cleanup.push(() => second.close());
    const other = phone();
    await other.core.submitReport({ category: 'no_power', severity: 1, lat: 52.2, lon: 21 });
    await other.engine.syncNow();
    await resident.engine.syncNow();

    expect(await resident.core.db.getMeta('sync.dataset')).toBe(app.store.datasetEpoch());
    expect((await resident.core.db.reports.toArray()).map((r) => r.category)).toEqual(['no_power']);
    expect(await resident.core.getHq()).toEqual(hq);

    // Without the new id the phone would ask for ops after its old cursor
    // and never see what the new server gets; now new reports arrive.
    await other.core.submitReport({ category: 'flood', severity: 2, lat: 52.2, lon: 21 });
    await other.engine.syncNow();
    await resident.engine.syncNow();
    expect(await resident.core.db.reports.count()).toBe(2);
  });
});

describe('demo reset (presentation data set)', () => {
  it('a phone drops its copy when the server switches to a new data set', async () => {
    app = await buildApp({ ...NO_WORKER, staffToken: 'staff-test' });
    cleanup.push(() => app.close());
    const resident = phone();
    await resident.engine.syncNow();
    const hq = await resident.core.getHq();
    expect(hq).toBeDefined();

    app.store.resetData('dataset-1');
    await resident.engine.syncNow();
    online = false;
    await resident.core.submitReport({ category: 'no_water', severity: 1, lat: 52.2, lon: 21 });
    online = true;
    // The report from before the reset stays out of the new data set.
    app.store.resetData('dataset-2');
    await resident.engine.syncNow();

    expect(await resident.core.db.reports.count()).toBe(0);
    expect(await resident.core.db.outbox.count()).toBe(0);
    expect(app.store.listRecords('report')).toHaveLength(0);
    expect(await resident.core.getHq()).toEqual(hq);
    expect(await resident.core.db.getMeta('sync.dataset')).toBe('dataset-2');

    // After the switch it syncs normally again.
    await resident.core.submitReport({ category: 'no_power', severity: 1, lat: 52.2, lon: 21 });
    await resident.engine.syncNow();
    expect(app.store.listRecords('report')).toHaveLength(1);
  });
});
