import { describe, expect, it } from 'vitest';
import type { Report, Resource } from '../types.js';
import { clusterReports, distanceMeters, orderedReports, reportTime } from './cluster.js';
import { verifyIncidents } from './index.js';
import { limitReports } from './rateLimit.js';
import { createMokotowScenario } from './scenario.js';
import { incidentPriority, scoreIncident, statusForCredibility } from './score.js';

const NOW = Date.UTC(2026, 11, 5, 14);
const MINUTE = 60_000;

function report(id: string, changes: Partial<Report> = {}): Report {
  return {
    id,
    deviceId: 'device-' + id,
    category: 'blocked_road',
    severity: 2,
    lat: 52.19,
    lon: 21.02,
    createdHlc: [NOW, 0, id].join(':'),
    channel: 'net',
    ...changes,
  };
}

describe('clustering', () => {
  it('uses category, distance and time regardless of arrival order', () => {
    const reports = [
      report('a'),
      report('b', { lat: 52.1908 }),
      report('c', { lat: 52.195 }),
      report('d', { category: 'flood' }),
      report('e', { createdHlc: [NOW + 181 * MINUTE, 0, 'e'].join(':') }),
    ];
    const clustered = clusterReports(reports);
    expect(clustered.map((cluster) => cluster.reports.map((member) => member.id))).toEqual([
      ['a', 'b'],
      ['c'],
      ['d'],
      ['e'],
    ]);
    expect(clusterReports([...reports].reverse())).toEqual(clustered);
    expect(distanceMeters(reports[0]!, reports[1]!)).toBeLessThan(150);
  });

  it('uses a 400 m radius for floods and a 30 minute window outside infrastructure', () => {
    const first = report('a', { category: 'flood' });
    const nearby = report('b', { category: 'flood', lat: 52.193 });
    const later = report('c', {
      category: 'flood',
      createdHlc: [NOW + 31 * MINUTE, 0, 'c'].join(':'),
    });
    expect(clusterReports([first, nearby, later]).map((cluster) => cluster.reports.length)).toEqual(
      [2, 1],
    );
  });

  it('keeps a chain from bridging separate incidents', () => {
    const reports = [report('a'), report('b', { lat: 52.191 }), report('c', { lat: 52.192 })];
    expect(clusterReports(reports).map((cluster) => cluster.reports.length)).toEqual([2, 1]);
  });

  it('keeps different resources and unrelated descriptions apart', () => {
    const waterA = report('a', { category: 'resource_status', resourceId: 'water-a' });
    const waterB = report('b', { category: 'resource_status', resourceId: 'water-b' });
    const otherA = report('c', { category: 'other', text: 'Zawalony budynek przy ul. Puławskiej' });
    const otherB = report('d', { category: 'other', text: 'Zawalony budynek przy Puławskiej' });
    const otherC = report('e', { category: 'other', text: 'Brak łączności z dyspozytorem' });
    expect(
      clusterReports([waterA, waterB, otherA, otherB, otherC]).map((cluster) =>
        cluster.reports.map((item) => item.id),
      ),
    ).toEqual([['a'], ['b'], ['c', 'd'], ['e']]);
  });

  it('filters invalid inputs, keeps replays idempotent and averages across the antimeridian', () => {
    const first = report('a', { lat: 0, lon: 179.9998 });
    const nearby = report('b', { lat: 0, lon: -179.9998 });
    const invalid = report('c', { createdHlc: 'bad' });
    expect(reportTime(first)).toBe(NOW);
    expect(reportTime(invalid)).toBeNaN();
    expect(orderedReports([first, nearby, first, invalid, report('d', { lat: 100 })])).toEqual([
      first,
      nearby,
    ]);
    expect(Math.abs(clusterReports([first, nearby])[0]!.lon)).toBeCloseTo(180, 5);
  });
});

describe('scoring', () => {
  it('treats multiple reports by one device as one source and uses the exact thresholds', () => {
    const repeated = report('b', { deviceId: 'device-a' });
    const cluster = clusterReports([report('a'), repeated, report('c')])[0]!;
    const result = scoreIncident(cluster, { now: NOW });
    expect(result.credibility).toBe(0.6);
    expect(result.breakdown.independentDevices).toBe(2);
    expect(statusForCredibility(0.299)).toBe('unverified');
    expect(statusForCredibility(0.3)).toBe('probable');
    expect(statusForCredibility(0.7)).toBe('probable');
    expect(statusForCredibility(0.701)).toBe('confirmed');
    expect(
      scoreIncident(clusterReports([report('a'), report('b'), report('c')])[0]!, { now: NOW })
        .credibility,
    ).toBe(0.8);
  });

  it('explains location, reputation, photo, votes and time decay', () => {
    const cluster = clusterReports([report('a', { photoThumb: 'fixture' })])[0]!;
    const result = scoreIncident(cluster, {
      now: NOW + 360 * MINUTE,
      histories: new Map([['device-a', { confirmed: 5, reviewed: 5 }]]),
      authorLocations: new Map([['a', { lat: 52.2, lon: 21.04 }]]),
      votes: [
        { deviceId: 'witness', kind: 'outdated' },
        { deviceId: 'witness', kind: 'false_alarm' },
      ],
    });
    expect(result.breakdown.photo).toBe(0.1);
    expect(result.breakdown.timeMultiplier).toBe(0.5);
    expect(result.breakdown.proximity).toBeCloseTo(-0.18);
    expect(result.breakdown.reputation).toBeGreaterThan(0);
    expect(result.breakdown.votes).toBe(-0.16);
    expect(result.credibility).toBeLessThan(0.3);
  });

  it('honours volunteer confirmation and authoritative staff decisions', () => {
    const cluster = clusterReports([report('a')])[0]!;
    expect(scoreIncident(cluster, { now: NOW, volunteerConfirmed: true })).toMatchObject({
      credibility: 1,
      status: 'confirmed',
    });
    expect(
      scoreIncident(cluster, { now: NOW, volunteerConfirmed: true, review: 'false_alarm' }),
    ).toMatchObject({ credibility: 0, status: 'false_alarm' });
    expect(scoreIncident(cluster, { now: NOW, review: 'resolved' }).status).toBe('resolved');
  });

  it('uses severity, credibility and recorded nearby occupancy for priority', () => {
    const cluster = clusterReports([report('a')])[0]!;
    const shelter: Resource = {
      id: 'shelter',
      type: 'shelter',
      name: 'Shelter',
      lat: cluster.lat,
      lon: cluster.lon,
      status: 'ok',
      statusConfirmedAt: NOW,
      confirmations: [],
      occupancy: 10,
      source: 'staff',
    };
    expect(incidentPriority(cluster, 0.6, [shelter])).toBe(12);
    expect(incidentPriority(cluster, 0.6, [{ ...shelter, lat: 52.3 }])).toBe(1.2);
  });

  it('limits burst traffic by device and leaves room for emergency reports', () => {
    const reports = Array.from({ length: 10 }, (_, index) =>
      report('r' + index, { deviceId: 'noisy' }),
    );
    const urgent = report('sos', { deviceId: 'noisy', category: 'sos_medical', severity: 3 });
    const later = report('later', {
      deviceId: 'noisy',
      createdHlc: [NOW + 10 * MINUTE, 0, 'noisy'].join(':'),
    });
    const limited = limitReports([...reports, urgent, later, reports[0]!]);
    expect(limited.limited).toHaveLength(2);
    expect(limited.accepted).toContain(urgent);
    expect(limited.accepted).toContain(later);
    expect(limited.spammedDevices.has('noisy')).toBe(true);
    const result = verifyIncidents({ reports, now: NOW });
    expect(result.incidents[0]!.status).toBe('unverified');
    expect(result.breakdowns.get(result.incidents[0]!.id)?.spam).toBe(-0.25);
  });

  it('never drops SOS reports, but marks a device that floods them as spam', () => {
    const sos = Array.from({ length: 5 }, (_, index) =>
      report('sos' + index, {
        deviceId: 'panic',
        category: 'sos_trapped',
        severity: 3,
        createdHlc: [NOW + index * MINUTE, 0, 'panic'].join(':'),
      }),
    );
    const limited = limitReports(sos);
    expect(limited.limited).toHaveLength(0);
    expect(limited.accepted).toHaveLength(5);
    expect(limited.spammedDevices.has('panic')).toBe(true);
    const result = verifyIncidents({ reports: sos, now: NOW + 5 * MINUTE });
    expect(result.incidents).toHaveLength(1);
    expect(result.incidents[0]!.reportIds).toHaveLength(5);
  });
});

describe('verification workflow', () => {
  it('keeps an incident ID and manual review when an earlier report syncs late', () => {
    const first = verifyIncidents({ reports: [report('later')], now: NOW });
    const id = first.incidents[0]!.id;
    const earlier = report('earlier', { createdHlc: [NOW - MINUTE, 0, 'earlier'].join(':') });
    const after = verifyIncidents({
      reports: [earlier, report('later')],
      now: NOW,
      previousIncidents: first.incidents,
      reviews: new Map([[id, 'false_alarm']]),
    });
    expect(after.incidents).toHaveLength(1);
    expect(after.incidents[0]).toMatchObject({
      id,
      reportIds: ['earlier', 'later'],
      status: 'false_alarm',
      priority: 0,
    });
  });

  it('keeps a confirmed incident confirmed as time passes, while its priority sinks', () => {
    const fire = (id: string) => report(id, { category: 'fire', severity: 3 });
    const reports = [fire('a'), fire('b'), fire('c')];
    const first = verifyIncidents({ reports, now: NOW });
    expect(first.incidents[0]).toMatchObject({ status: 'confirmed', credibility: 0.8 });

    const later = verifyIncidents({
      reports,
      now: NOW + 120 * MINUTE,
      previousIncidents: first.incidents,
    });
    expect(later.incidents[0]).toMatchObject({ status: 'confirmed', credibility: 0.8 });
    expect(later.incidents[0]!.priority).toBeLessThan(first.incidents[0]!.priority / 2);

    // Without the earlier run the same reports would have decayed away.
    expect(verifyIncidents({ reports, now: NOW + 120 * MINUTE }).incidents[0]!.status).not.toBe(
      'confirmed',
    );
  });

  it('still lets on-site votes demote a confirmed incident', () => {
    const fire = (id: string) => report(id, { category: 'fire', severity: 3 });
    const reports = [fire('a'), fire('b'), fire('c')];
    const first = verifyIncidents({ reports, now: NOW });
    const id = first.incidents[0]!.id;
    const voted = verifyIncidents({
      reports,
      now: NOW + 10 * MINUTE,
      previousIncidents: first.incidents,
      votes: new Map([
        [
          id,
          [
            { deviceId: 'v1', kind: 'false_alarm' as const },
            { deviceId: 'v2', kind: 'false_alarm' as const },
          ],
        ],
      ]),
    });
    expect(voted.incidents[0]!.status).toBe('probable');
  });

  it('replays 200 reports into 36 incidents with six unverified false reports and three SOS incidents', () => {
    const scenario = createMokotowScenario(NOW);
    const result = verifyIncidents({ ...scenario, now: NOW });
    expect(scenario.reports).toHaveLength(200);
    expect(createMokotowScenario(NOW)).toEqual(scenario);
    expect(result.incidents).toHaveLength(36);
    expect(
      result.incidents.filter((incident) => incident.category.startsWith('sos_')),
    ).toHaveLength(3);
    const fakeCases = result.incidents.filter((incident) =>
      incident.reportIds.some((id) => scenario.fakeReportIds.includes(id)),
    );
    expect(fakeCases).toHaveLength(6);
    expect(fakeCases.every((incident) => incident.status === 'unverified')).toBe(true);
  });
});

describe('Mokotów scenario', () => {
  it('produces reports that pass op validation', async () => {
    const { reportOp, validateOp } = await import('../index.js');
    const { reports } = createMokotowScenario(NOW);
    const ctx = (deviceId: string) => ({
      deviceId,
      nextHlc: () => reports.find((r) => r.deviceId === deviceId)!.createdHlc,
    });
    const invalid = reports
      .map((r) => validateOp(reportOp(ctx(r.deviceId), r)))
      .filter((reason) => reason !== null);
    expect(invalid).toEqual([]);
  });
});

describe('channels', () => {
  it('counts a report sent by SMS and synced later as one device', async () => {
    const { decodeCompact, encodeCompact } = await import('../codec.js');
    const { formatHlc } = await import('../hlc.js');
    const online = report('a', {
      deviceId: 'phone-1',
      createdHlc: formatHlc({ wall: NOW, counter: 0, deviceId: 'phone-1' }),
    });
    const sms = { ...decodeCompact(encodeCompact(online)), id: 'sms-copy' };
    const witness = report('b', {
      deviceId: 'phone-2',
      createdHlc: formatHlc({ wall: NOW, counter: 0, deviceId: 'phone-2' }),
    });
    const result = verifyIncidents({ reports: [sms, online, witness], now: NOW });
    expect(result.incidents).toHaveLength(1);
    expect(result.incidents[0]!.reportIds.sort()).toEqual(['a', 'b']);
    expect(result.breakdowns.get(result.incidents[0]!.id)?.independentDevices).toBe(2);
  });
});
