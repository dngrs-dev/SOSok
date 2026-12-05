import { afterEach, describe, expect, it } from 'vitest';
import {
  type Broadcast,
  projectIncident,
  putOp,
  toBase64,
  verifyBroadcast,
  verifyOp,
} from '@sosok/shared';
import { buildApp } from './app.js';
import { Hq } from './hq.js';
import { OpStore } from './store.js';
import { reportOp, T } from './testing.js';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c();
});

describe('Hq', () => {
  it('keeps one key per database, or derives it from a seed', () => {
    const store = new OpStore();
    cleanup.push(() => store.close());
    const a = new Hq(store);
    expect(new Hq(store).publicKey).toBe(a.publicKey);
    const seed = toBase64(new Uint8Array(32).fill(1));
    const fromSeed = new Hq(new OpStore(), seed);
    expect(new Hq(new OpStore(), seed).publicKey).toBe(fromSeed.publicKey);
    expect(fromSeed.publicKey).not.toBe(a.publicKey);
  });

  it('commits signed ops ordered after everything the server has seen', () => {
    const store = new OpStore();
    cleanup.push(() => store.close());
    // A phone whose clock is 5 s ahead of the server's.
    const hq = new Hq(store, undefined, () => T);
    const future = reportOp('dev-a', 'r1', T + 5000);
    store.ingest([future]);
    const [op] = [
      putOp(hq.opContext(), 'incident', 'inc-1', {
        category: 'fire',
        reportIds: ['r1'],
        lat: 52,
        lon: 21,
        credibility: 0.5,
        status: 'probable',
        priority: 1,
        firstSeen: 1,
        lastSeen: 1,
      }),
    ];
    const res = hq.commit([op!]);
    const stored = res.added[0]!;
    expect(verifyOp(stored, hq.publicKey)).toBe(true);
    expect(stored.hlc > future.hlc).toBe(true);
    expect(projectIncident(store.getRecord('incident', 'inc-1')!)?.status).toBe('probable');
  });
});

describe('broadcast api', () => {
  it('creates signed broadcasts phones can verify', async () => {
    const app = await buildApp({ staffToken: 'secret' });
    cleanup.push(() => app.close());
    const hqInfo = (await app.inject({ method: 'GET', url: '/api/hq' })).json<{
      publicKey: string;
    }>();

    const denied = await app.inject({
      method: 'POST',
      url: '/api/broadcast',
      payload: { kind: 'info', payload: 'x' },
    });
    expect(denied.statusCode).toBe(401);

    const created = await app.inject({
      method: 'POST',
      url: '/api/broadcast',
      headers: { 'x-staff-token': 'secret' },
      payload: { kind: 'alert', payload: { text: 'Ewakuacja ul. Puławska' } },
    });
    expect(created.statusCode).toBe(201);
    const b = created.json<Broadcast>();
    expect(b.seq).toBe(1);
    expect(verifyBroadcast(b, hqInfo.publicKey)).toBe(true);

    const list = await app.inject({ method: 'GET', url: '/api/broadcasts?since=0' });
    expect(list.json<{ broadcasts: Broadcast[] }>().broadcasts).toEqual([b]);
    const none = await app.inject({ method: 'GET', url: '/api/broadcasts?since=1' });
    expect(none.json<{ broadcasts: Broadcast[] }>().broadcasts).toEqual([]);
  });

  it('rejects malformed broadcasts', async () => {
    const app = await buildApp();
    cleanup.push(() => app.close());
    const res = await app.inject({
      method: 'POST',
      url: '/api/broadcast',
      payload: { kind: 'nope' },
    });
    expect(res.statusCode).toBe(400);
  });
});
