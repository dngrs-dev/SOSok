import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deviceIdFromPublicKey,
  encodeEter,
  generateDeviceKeys,
  type Resource,
  signBroadcast,
  verifyVolunteerPresence,
  type VolunteerPresence,
} from '@sosok/shared';
import { DataCore, META_VOLUNTEER_PRESENCE } from './core.js';
import { SosokDB } from './db.js';
import { readMyReports } from './myReports.js';

let n = 0;
const cores: DataCore[] = [];
function newCore(now?: () => number): DataCore {
  const core = new DataCore(new SosokDB(`test-${++n}`), now);
  cores.push(core);
  return core;
}
afterEach(async () => {
  for (const c of cores.splice(0)) await c.db.delete();
});

const water: Resource = {
  id: 'osm:node/1',
  type: 'water',
  name: 'Studnia',
  lat: 52.2,
  lon: 21,
  status: 'ok',
  statusConfirmedAt: 0,
  confirmations: [],
  source: 'osm',
};

describe('DataCore', () => {
  it('creates a persistent device identity', async () => {
    const core = newCore();
    await core.init();
    const id = core.deviceId;
    expect(id).toHaveLength(16);
    const again = new DataCore(core.db);
    await again.init();
    expect(again.deviceId).toBe(id);
  });

  it('submitReport stores the report and queues a signed op', async () => {
    const core = newCore();
    const report = await core.submitReport({
      category: 'sos_medical',
      severity: 3,
      lat: 52.2,
      lon: 21,
    });
    expect(await core.db.reports.get(report.id)).toMatchObject({
      category: 'sos_medical',
      deviceId: core.deviceId,
    });
    const queued = await core.exportOpsSince();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ entity: 'report', priority: 0 });
    expect(queued[0]!.sig).toBeTruthy();
  });

  it('records progress transitions and hides reports without dropping their outbox ops', async () => {
    let now = Date.UTC(2026, 11, 5);
    const core = newCore(() => now);
    const report = await core.submitReport({
      category: 'need_water',
      severity: 1,
      lat: 52.2,
      lon: 21,
    });
    const [op] = await core.exportOpsSince();
    await core.hideMyReport(report.id);
    expect(await core.db.outbox.count()).toBe(1);
    expect(await readMyReports(core.db, core.deviceId)).toMatchObject([
      { id: report.id, hidden: true, progress: 'queued', statusAt: now },
    ]);

    now += 60_000;
    await core.applyOps([], 'net', [op!.opId]);
    const sentAt = now;
    now += 60_000;
    await core.applyOps([op!], 'net', [op!.opId]);
    const reopened = new DataCore(core.db);
    await reopened.init();
    expect(await readMyReports(reopened.db, reopened.deviceId)).toMatchObject([
      { id: report.id, hidden: true, progress: 'sent', statusAt: sentAt },
    ]);
  });

  it('never shows a report going back to an earlier stage', async () => {
    const core = newCore();
    const report = await core.submitReport({ category: 'fire', severity: 3, lat: 52.2, lon: 21 });
    const [op] = await core.exportOpsSince();
    await core.applyOps([], 'net', [op!.opId]);
    const incident = {
      id: 'incident:1',
      category: 'fire' as const,
      reportIds: [report.id],
      lat: 52.2,
      lon: 21,
      credibility: 0.8,
      status: 'confirmed' as const,
      priority: 2,
      firstSeen: 0,
      lastSeen: 0,
    };
    await core.putIncident(incident);
    expect((await readMyReports(core.db, core.deviceId))[0]?.progress).toBe('verified');

    await core.putIncident({ ...incident, credibility: 0.5, status: 'probable' });
    expect((await readMyReports(core.db, core.deviceId))[0]?.progress).toBe('verified');

    // A false alarm is a real outcome and always shows.
    await core.putIncident({ ...incident, status: 'false_alarm' });
    expect((await readMyReports(core.db, core.deviceId))[0]?.progress).toBe('dismissed');
  });

  it('signs the volunteer name and approximate position for HQ', async () => {
    let now = Date.UTC(2026, 11, 6, 12);
    const core = newCore(() => now);
    const presence = () => core.db.getMeta<VolunteerPresence>(META_VOLUNTEER_PRESENCE);

    await core.updateVolunteerLocation({ lat: 52.19376, lon: 21.03451 });
    expect(await presence()).toBeUndefined(); // not a volunteer yet: nothing shared

    await core.setVolunteerAvailable(true);
    await core.setVolunteerName('  Anna ');
    await core.updateVolunteerLocation({ lat: 52.19376, lon: 21.03451 });
    const first = await presence();
    expect(first).toMatchObject({ available: true, name: 'Anna', lat: 52.194, lon: 21.035 });
    expect(verifyVolunteerPresence(first!, core.publicKey)).toBe(true);

    now += 60_000;
    await core.updateVolunteerLocation({ lat: 52.1945, lon: 21.035 }); // ~60 m: not worth it
    expect((await presence())!.hlc).toBe(first!.hlc);
    await core.updateVolunteerLocation({ lat: 52.198, lon: 21.035 }); // ~400 m
    expect(await presence()).toMatchObject({ lat: 52.198, name: 'Anna' });

    await core.setVolunteerAvailable(false);
    const left = await presence();
    expect(left).toMatchObject({ available: false, name: 'Anna' });
    expect(left!.lat).toBeUndefined();
    expect(verifyVolunteerPresence(left!, core.publicKey)).toBe(true);
  });

  it('a report about a resource also updates its status', async () => {
    const core = newCore();
    await core.seedResources([water]);
    await core.submitReport({
      category: 'resource_status',
      severity: 1,
      lat: 52.2,
      lon: 21,
      resourceId: water.id,
      resourceStatus: 'empty',
    });
    const r = await core.db.resources.get(water.id);
    expect(r).toMatchObject({ status: 'empty', confirmations: [core.deviceId] });
  });

  it('seeding resources keeps ops applied on top of the base', async () => {
    const core = newCore();
    await core.seedResources([water]);
    await core.updateResourceStatus(water.id, 'queue');
    await core.seedResources([{ ...water, name: 'Studnia (nowa nazwa)' }]);
    expect(await core.db.resources.get(water.id)).toMatchObject({
      status: 'queue',
      name: 'Studnia (nowa nazwa)',
    });
  });

  it('two offline phones exchange ops via QR and converge', async () => {
    const a = newCore();
    const b = newCore();
    await a.seedResources([{ ...water, occupancy: 0 }]);
    await b.seedResources([{ ...water, occupancy: 0 }]);
    await a.changeOccupancy(water.id, 5);
    await b.changeOccupancy(water.id, 5);
    await a.updateResourceStatus(water.id, 'empty');
    await b.updateResourceStatus(water.id, 'queue');

    // a → b, then b → a (two-way QR exchange)
    const toB = await a.exportOpsSince(await b.getPeerVector());
    const resB = await b.importOps(toB, 'qr');
    expect(resB.added).toBe(toB.length);
    const toA = await b.exportOpsSince(await a.getPeerVector());
    await a.importOps(toA, 'qr');

    const ra = await a.db.resources.get(water.id);
    const rb = await b.db.resources.get(water.id);
    expect(ra).toEqual(rb);
    expect(ra!.occupancy).toBe(10);

    // Replaying the same QR packet changes nothing.
    expect((await b.importOps(toB, 'qr')).added).toBe(0);
    expect((await b.importOps(toB, 'qr')).duplicates).toBe(toB.length);
  });

  it('records conflicts for the demo screen', async () => {
    const a = newCore();
    const b = newCore();
    await a.updateResourceStatus(water.id, 'ok');
    await b.updateResourceStatus(water.id, 'empty');
    const res = await a.importOps(await b.exportOpsSince({}), 'qr');
    expect(res.conflicts.length).toBeGreaterThan(0);
    expect(await a.db.conflicts.count()).toBeGreaterThan(0);
  });

  it('ops received over QR are queued for forwarding to HQ (courier)', async () => {
    const resident = newCore();
    const courier = newCore();
    await resident.submitReport({ category: 'fire', severity: 2, lat: 52.2, lon: 21 });
    await courier.importOps(await resident.exportOpsSince(), 'qr');
    const outbox = await courier.exportOpsSince();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.deviceId).toBe(resident.deviceId);
  });

  it('rejects invalid ops from channels', async () => {
    const core = newCore();
    const res = await core.importOps([{ nope: true }, 42], 'qr');
    expect(res).toMatchObject({ added: 0, rejected: 2 });
  });

  it('task lifecycle: staff creates, volunteer takes and completes', async () => {
    const staff = newCore();
    const volunteer = newCore();
    const task = await staff.createTask({ title: 'Dowieź wodę', priority: 5 });
    await volunteer.importOps(await staff.exportOpsSince(), 'qr');
    await volunteer.takeTask(task.id);
    await volunteer.completeTask(task.id);
    await staff.importOps(await volunteer.exportOpsSince(await staff.getPeerVector()), 'qr');
    expect(await staff.db.tasks.get(task.id)).toMatchObject({
      state: 'done',
      assigneeDeviceId: volunteer.deviceId,
    });
  });

  it('staff decision overrides the automatic incident status', async () => {
    const core = newCore();
    await core.putIncident({
      id: 'inc-1',
      category: 'fire',
      reportIds: [],
      lat: 52,
      lon: 21,
      credibility: 0.1,
      status: 'unverified',
      priority: 1,
      firstSeen: 1,
      lastSeen: 1,
    });
    await core.decideIncident('inc-1', 'confirmed');
    expect((await core.db.incidents.get('inc-1'))!.status).toBe('confirmed');
  });
});

describe('seedResources fingerprint', () => {
  it('skips an unchanged seed and re-seeds when the base data changes', async () => {
    const core = new DataCore(new SosokDB('seed-fingerprint'));
    const point = {
      id: 'osm:node/9',
      type: 'water' as const,
      name: 'Studnia',
      lat: 52.2,
      lon: 21,
      status: 'unknown' as const,
      statusConfirmedAt: 0,
      confirmations: [],
      source: 'osm' as const,
    };
    await core.seedResources([point]);
    await core.db.resources.clear();
    await core.seedResources([point]); // same data: skipped
    expect(await core.db.resources.count()).toBe(0);
    await core.seedResources([{ ...point, name: 'Studnia oligoceńska' }]);
    expect((await core.db.resources.get(point.id))?.name).toBe('Studnia oligoceńska');
    await core.db.delete();
  });
});

describe('staff-only ops over QR', () => {
  it('drops a staff decision relayed from a phone that is not HQ', async () => {
    const fake = new DataCore(new SosokDB('qr-staff-fake'));
    const phone = new DataCore(new SosokDB('qr-staff-phone'));
    await fake.decideIncident('inc-1', 'false_alarm');
    await fake.submitReport({ category: 'no_water', severity: 1, lat: 52.2, lon: 21 });
    const res = await phone.importOps(await fake.exportOpsSince({}), 'qr');
    expect(res.added).toBe(1); // the report, not the decision
    expect(res.rejected).toBe(1);
    expect(await phone.db.incidents.count()).toBe(0);
    await fake.db.delete();
    await phone.db.delete();
  });
});

describe('Eter packets (PLAN.md F5)', () => {
  it('stores only announcements signed by the pinned HQ key', async () => {
    const core = new DataCore(new SosokDB('eter-import'));
    const hq = generateDeviceKeys();
    const packet = encodeEter({ seq: 5, kind: 'info', text: 'Punkt wody czynny' }, hq.secretKey);
    expect((await core.importEterPacket(packet)).result).toBe('no-hq');
    await core.pinHq({ deviceId: deviceIdFromPublicKey(hq.publicKey), publicKey: hq.publicKey });
    const forged = encodeEter(
      { seq: 6, kind: 'alert', text: 'Fałsz' },
      generateDeviceKeys().secretKey,
    );
    expect((await core.importEterPacket(forged)).result).toBe('rejected');
    expect(await core.importEterPacket(packet)).toMatchObject({
      result: 'added',
      message: { seq: 5, text: 'Punkt wody czynny' },
    });
    expect((await core.importEterPacket(packet)).result).toBe('duplicate');
    const row = await core.db.broadcasts.get('eter:5');
    expect(row).toMatchObject({ channel: 'sound', payload: { message: 'Punkt wody czynny' } });
    await core.db.delete();
  });

  it('still fetches the full announcement and the ones missed before a heard one', async () => {
    const core = new DataCore(new SosokDB('eter-seq'));
    const hq = generateDeviceKeys();
    await core.pinHq({ deviceId: deviceIdFromPublicKey(hq.publicKey), publicKey: hq.publicKey });
    const announce = (seq: number, message: string) =>
      core.importBroadcast(
        signBroadcast({ id: `b${seq}`, seq, kind: 'info', payload: { message } }, hq),
        'net',
      );
    expect(await announce(2, 'Woda na Puławskiej')).toBe('added');
    await core.importEterPacket(encodeEter({ seq: 5, kind: 'info', text: 'Prąd' }, hq.secretKey));
    expect(await core.lastBroadcastSeq()).toBe(2);
    expect(await announce(5, 'Prąd wraca o 18:00')).toBe('added');
    expect(await core.db.broadcasts.get('eter:5')).toBeUndefined();
    expect(await core.lastBroadcastSeq()).toBe(5);
    await core.db.delete();
  });
});
