import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { formatHlc, projectReport, projectResource } from '@sosok/shared';
import { OpStore } from './store.js';
import { reportOp, statusOp, T } from './testing.js';

let store: OpStore;
afterEach(() => store?.close());

describe('OpStore', () => {
  it('stores ops once and merges them into entities', () => {
    store = new OpStore();
    const op = reportOp('dev-a', 'rep-1');
    const first = store.ingest([op]);
    const second = store.ingest([op]);
    expect(first.added).toHaveLength(1);
    expect(second).toMatchObject({ added: [], duplicates: [op.opId] });
    expect(store.countOps()).toBe(1);
    expect(projectReport(store.getRecord('report', 'rep-1')!)?.deviceId).toBe('dev-a');
  });

  it('merges concurrent edits with LWW and reports the conflict', () => {
    store = new OpStore();
    const res = store.ingest([
      statusOp('dev-b', 'w1', 'empty', T + 2),
      statusOp('dev-a', 'w1', 'ok', T + 1),
    ]);
    expect(res.conflicts).toHaveLength(1);
    const rec = store.getRecord('resource', 'w1')!;
    const base = {
      id: 'w1',
      type: 'water' as const,
      name: 'W',
      lat: 52,
      lon: 21,
      status: 'unknown' as const,
      statusConfirmedAt: 0,
      confirmations: [],
      source: 'osm' as const,
    };
    expect(projectResource(rec, base)?.status).toBe('empty');
  });

  it('pages ops by cursor and skips the requesting device', () => {
    store = new OpStore();
    store.ingest([
      reportOp('dev-a', 'a1'),
      reportOp('dev-b', 'b1'),
      reportOp('dev-a', 'a2'),
      reportOp('dev-b', 'b2'),
    ]);
    const p1 = store.opsSince(0, 1, 'dev-a');
    expect(p1.ops.map((o) => o.entityId)).toEqual(['b1']);
    expect(p1.more).toBe(true);
    const p2 = store.opsSince(p1.cursor, 1, 'dev-a');
    expect(p2.ops.map((o) => o.entityId)).toEqual(['b2']);
    expect(p2.more).toBe(false);
    expect(p2.cursor).toBe(4);
    expect(store.opsSince(p2.cursor, 10, 'dev-a')).toEqual({ ops: [], cursor: 4, more: false });
  });

  it('notifies listeners only about new ops', () => {
    store = new OpStore();
    const seen: string[] = [];
    store.onOpsAdded((ops) => seen.push(...ops.map((o) => o.opId)));
    const op = reportOp('dev-a', 'x');
    store.ingest([op]);
    store.ingest([op]);
    expect(seen).toEqual([op.opId]);
  });

  it('rebuilds entities from the op-log', () => {
    store = new OpStore();
    store.ingest([statusOp('dev-a', 'w1', 'ok'), statusOp('dev-b', 'w1', 'queue', T + 5)]);
    const before = store.getRecord('resource', 'w1');
    store.db.prepare('DELETE FROM entities').run();
    store.rebuildEntities();
    expect(store.getRecord('resource', 'w1')).toEqual(before);
  });

  it('persists meta values', () => {
    store = new OpStore();
    expect(store.getMeta('x')).toBeUndefined();
    store.setMeta('x', { a: 1 });
    store.setMeta('x', { a: 2 });
    expect(store.getMeta('x')).toEqual({ a: 2 });
  });

  it('keeps the first public key of a device', () => {
    store = new OpStore();
    store.touchDevice('dev-a', 'key-1');
    store.touchDevice('dev-a', 'key-2');
    store.touchDevice('dev-a', undefined);
    expect(store.getDevicePublicKey('dev-a')).toBe('key-1');
  });

  it('stores broadcasts with increasing seq', () => {
    store = new OpStore();
    const b1 = store.addBroadcast((seq) => ({
      id: 'b1',
      seq,
      kind: 'info',
      payload: { text: 'hi' },
      sig: 's',
    }));
    const b2 = store.addBroadcast((seq) => ({
      id: 'b2',
      seq,
      kind: 'alert',
      payload: null,
      sig: 's',
    }));
    expect(b2.seq).toBeGreaterThan(b1.seq);
    expect(store.broadcastsSince(b1.seq)).toEqual([b2]);
  });
});

describe('OpStore migrations', () => {
  it('adds the volunteer name and location to a database from before them', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'sosok-store-')), 'old.sqlite');
    const old = new Database(path);
    old.exec(`CREATE TABLE volunteer_presence (
      device_id TEXT PRIMARY KEY, hlc TEXT NOT NULL, available INTEGER NOT NULL)`);
    old
      .prepare('INSERT INTO volunteer_presence VALUES (?, ?, 1)')
      .run('vol-1', formatHlc({ wall: 1000, counter: 0, deviceId: 'vol-1' }));
    old.close();

    store = new OpStore(path);
    expect(store.volunteerRoster()).toEqual([{ deviceId: 'vol-1', at: 1000 }]);
    store.setVolunteerPresence('vol-1', {
      hlc: formatHlc({ wall: 2000, counter: 0, deviceId: 'vol-1' }),
      available: true,
      lat: 52.2,
      lon: 21,
      name: 'Anna',
      sig: '',
    });
    expect(store.volunteerRoster()).toEqual([
      { deviceId: 'vol-1', at: 2000, name: 'Anna', lat: 52.2, lon: 21 },
    ]);
  });
});

describe('data set id', () => {
  it('is created once and kept across restarts until a demo reset', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'sosok-store-')), 'data.sqlite');
    store = new OpStore(path);
    expect(store.datasetEpoch()).toBeUndefined();
    expect(store.ensureDatasetEpoch('first')).toBe('first');
    store.close();

    store = new OpStore(path);
    expect(store.ensureDatasetEpoch('second')).toBe('first');
    store.resetData('demo');
    expect(store.ensureDatasetEpoch('third')).toBe('demo');
  });
});
