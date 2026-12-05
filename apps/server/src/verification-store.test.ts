import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { formatHlc, type Incident, type Op, type Resource } from '@sosok/shared';
import { buildApp } from './app.js';
import { parsePoi } from './poi.js';
import { reportOp, statusOp, T } from './testing.js';
import { createVerificationStore } from './verification-store.js';

let app: FastifyInstance;
afterEach(async () => app?.close());

function incident(id: string, reportIds: string[], extra: Partial<Incident> = {}): Incident {
  return {
    id,
    category: 'no_water',
    reportIds,
    lat: 52.2,
    lon: 21,
    credibility: 0.6,
    status: 'probable',
    priority: 5,
    firstSeen: T,
    lastSeen: T,
    ...extra,
  };
}

function staffOp(entity: Op['entity'], entityId: string, field: string, value: unknown): Op {
  return {
    opId: `staff-${entity}-${entityId}-${field}`,
    hlc: formatHlc({ wall: T + 60_000, counter: 0, deviceId: 'staff' }),
    deviceId: 'staff',
    entity,
    entityId,
    field,
    kind: field === 'state' ? 'state' : 'lww',
    value,
    priority: 1,
  };
}

const shelter: Resource = {
  id: 'osm:node/1',
  type: 'shelter',
  name: 'Schron',
  lat: 52.2,
  lon: 21,
  status: 'unknown',
  statusConfirmedAt: 0,
  confirmations: [],
  source: 'osm',
};

describe('app.importOps', () => {
  it('stores valid ops once and reports invalid ones (SMS / courier intake)', async () => {
    app = await buildApp();
    const good = reportOp('sms-dev', 'r1');
    const bad = { ...reportOp('sms-dev', 'r2'), kind: 'lww' };
    expect(app.importOps([good, bad])).toMatchObject({
      added: 1,
      rejected: 1,
      accepted: [good.opId],
    });
    expect(app.importOps([good])).toMatchObject({ added: 0, duplicates: 1 });
    expect(app.store.countOps()).toBe(1);
  });
});

describe('createVerificationStore', () => {
  it('reads reports and layers resource ops on the OSM bases', async () => {
    app = await buildApp();
    expect(
      app.importOps([reportOp('dev-a', 'r1'), statusOp('dev-a', shelter.id, 'ok')]).added,
    ).toBe(2);
    const data = createVerificationStore(app, [shelter]).read();
    expect(data.reports.map((r) => r.id)).toEqual(['r1']);
    expect(data.resources).toEqual([expect.objectContaining({ id: shelter.id, status: 'ok' })]);
  });

  it('writes incidents as HQ ops and only re-sends fields that changed', async () => {
    app = await buildApp();
    app.importOps([reportOp('dev-a', 'r1')]);
    const vs = createVerificationStore(app);
    vs.replaceIncidents([incident('i1', ['r1'])]);
    const after = app.store.countOps();
    expect(vs.read().previousIncidents).toEqual([incident('i1', ['r1'])]);

    vs.replaceIncidents([incident('i1', ['r1'])]); // no change, no op
    expect(app.store.countOps()).toBe(after);

    // Decay below 0.01 is not worth an op to every phone.
    vs.replaceIncidents([incident('i1', ['r1'], { credibility: 0.6004 })]);
    expect(app.store.countOps()).toBe(after);

    vs.replaceIncidents([incident('i1', ['r1'], { credibility: 0.8004, status: 'confirmed' })]);
    expect(app.store.countOps()).toBe(after + 1);
    const ops = app.store.opsSince(after, 10).ops;
    expect(ops[0]).toMatchObject({
      deviceId: app.hq.deviceId,
      value: { credibility: 0.8, status: 'confirmed' },
    });
    expect(ops[0]!.sig).toBeTruthy();
  });

  it('empties incidents whose reports moved to another incident', async () => {
    app = await buildApp();
    app.importOps([reportOp('dev-a', 'r1'), reportOp('dev-b', 'r2')]);
    const vs = createVerificationStore(app);
    vs.replaceIncidents([incident('i1', ['r1']), incident('i2', ['r2'])]);
    // Re-clustering merged both reports into i1; i2 must not stay in the HQ queue.
    vs.replaceIncidents([incident('i1', ['r1', 'r2'])]);
    const byId = new Map(vs.read().previousIncidents!.map((i) => [i.id, i]));
    expect(byId.get('i1')!.reportIds).toEqual(['r1', 'r2']);
    expect(byId.get('i2')).toMatchObject({ reportIds: [], priority: 0, credibility: 0 });
    const after = app.store.countOps();
    vs.replaceIncidents([incident('i1', ['r1', 'r2'])]); // already empty: no new op
    expect(app.store.countOps()).toBe(after);
  });

  it('turns staff decisions and finished tasks into verification signals', async () => {
    app = await buildApp();
    app.importOps([reportOp('dev-good', 'r1'), reportOp('dev-bad', 'r2')]);
    const vs = createVerificationStore(app);
    vs.replaceIncidents([incident('i1', ['r1']), incident('i2', ['r2'], { category: 'fire' })]);
    app.importOps([
      staffOp('incident', 'i1', 'manualStatus', 'confirmed'),
      staffOp('incident', 'i2', 'manualStatus', 'false_alarm'),
      staffOp('task', 't1', 'incidentId', 'i1'),
      staffOp('task', 't1', 'title', 'Water'),
      staffOp('task', 't1', 'priority', 1),
      staffOp('task', 't1', 'state', 'done'),
    ]);
    const data = vs.read();
    expect(data.reviews).toEqual(
      new Map([
        ['i1', 'confirmed'],
        ['i2', 'false_alarm'],
      ]),
    );
    expect(data.volunteerConfirmations).toEqual(new Set(['i1']));
    expect(data.histories?.get('dev-good')).toEqual({ confirmed: 1, reviewed: 1 });
    expect(data.histories?.get('dev-bad')).toEqual({ confirmed: 0, reviewed: 1 });

    // The worker does not overwrite a staff decision with its own status.
    const before = app.store.countOps();
    vs.replaceIncidents([incident('i1', ['r1'], { status: 'confirmed' })]);
    expect(app.store.countOps()).toBe(before);
  });
});

describe('parsePoi', () => {
  it('keeps valid points and skips broken features', () => {
    const resources = parsePoi({
      features: [
        {
          geometry: { type: 'Point', coordinates: [21, 52.2] },
          properties: { id: 'osm:node/1', type: 'shelter', name: 'Schron', source: 'osm' },
        },
        {
          geometry: { type: 'Point', coordinates: [21, 52.2] },
          properties: { id: 'x', type: 'spaceship' },
        },
        {
          geometry: { type: 'LineString', coordinates: [] },
          properties: { id: 'y', type: 'water' },
        },
      ],
    });
    expect(resources).toEqual([shelter]);
  });
});
