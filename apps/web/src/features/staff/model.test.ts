import {
  createMokotowScenario,
  type Incident,
  type Resource,
  type ScoreBreakdown,
  verifyIncidents,
} from '@sosok/shared';
import { describe, expect, it } from 'vitest';
import {
  credibilityLevel,
  displayStatus,
  explainScore,
  groupQueue,
  knownVolunteers,
  matchesFilter,
  nextStep,
  queueCounts,
  rankVolunteers,
  serverCaughtUp,
  shortDeviceId,
  staffView,
  tallyPoints,
} from './model';

const NOW = Date.UTC(2026, 11, 5, 14);
const scenario = createMokotowScenario(NOW);
const server = verifyIncidents({ ...scenario, now: NOW });

describe('staffView', () => {
  it('verifies locally while the server has not clustered every report', () => {
    const view = staffView({
      reports: scenario.reports,
      resources: [],
      incidents: [],
      tasks: [],
      now: NOW,
    });
    expect(view.local).toBe(true);
    expect(view.verification.incidents).toHaveLength(36);
  });

  it('shows the synced incidents once the server caught up, keeping their statuses', () => {
    const decided: Incident[] = server.incidents.map((i, n) =>
      n === 0 ? { ...i, status: 'false_alarm', manualStatus: 'false_alarm', priority: 0 } : i,
    );
    const view = staffView({
      reports: scenario.reports,
      resources: [],
      incidents: decided,
      tasks: [],
      now: NOW,
    });
    expect(view.local).toBe(false);
    expect(view.verification.incidents).toHaveLength(36);
    const first = view.verification.incidents.find((i) => i.id === decided[0]!.id);
    expect(first?.status).toBe('false_alarm');
    // Sorted by priority, the dismissed one last.
    expect(view.verification.incidents.at(-1)?.id).toBe(decided[0]!.id);
  });

  it('prefers the score breakdown the server computed', () => {
    const id = server.incidents[0]!.id;
    const fromServer = { ...server.breakdowns.get(id)!, reputation: -0.5 } as ScoreBreakdown;
    const view = staffView({
      reports: scenario.reports,
      resources: [],
      incidents: server.incidents,
      tasks: [],
      now: NOW,
      serverBreakdowns: new Map([[id, fromServer]]),
    });
    expect(view.verification.breakdowns.get(id)?.reputation).toBe(-0.5);
    // Never a local explanation next to a server score.
    expect(view.verification.breakdowns.size).toBe(1);
  });

  it('keeps the fakes unverified offline when the demo signals are known', () => {
    const demoSignals = {
      histories: [...scenario.histories],
      authorLocations: [...scenario.authorLocations],
    };
    const view = staffView({
      reports: scenario.reports,
      resources: [],
      incidents: [],
      tasks: [],
      now: NOW,
      demoSignals,
    });
    expect(view.local).toBe(true);
    const fakes = view.verification.incidents.filter((i) =>
      i.reportIds.some((id) => scenario.fakeReportIds.includes(id)),
    );
    expect(fakes).toHaveLength(6);
    expect(fakes.every((i) => i.status === 'unverified')).toBe(true);
  });

  it('hides incidents the worker emptied', () => {
    const emptied: Incident = { ...server.incidents[0]!, id: 'gone', reportIds: [], priority: 0 };
    const view = staffView({
      reports: scenario.reports,
      resources: [],
      incidents: [...server.incidents, emptied],
      tasks: [],
      now: NOW,
    });
    expect(view.local).toBe(false);
    expect(view.verification.incidents.some((i) => i.id === 'gone')).toBe(false);
  });
});

it('knows when every clustered report is in a synced incident', () => {
  expect(serverCaughtUp([], [])).toBe(true);
  expect(serverCaughtUp(server.incidents, server.incidents)).toBe(true);
  expect(serverCaughtUp(server.incidents, server.incidents.slice(1))).toBe(false);
});

it('stays on the server result when some reports are rate-limited', () => {
  // One device sending 12 reports in a minute: the extra ones are limited
  // and belong to no incident.
  const spam = Array.from({ length: 12 }, (_, i) => ({
    ...scenario.reports[10]!,
    id: `spam-${i}`,
    deviceId: 'spammer',
  }));
  const reports = [...scenario.reports, ...spam];
  const serverRun = verifyIncidents({ ...scenario, reports, now: NOW });
  expect(serverRun.limitedReportCount).toBeGreaterThan(0);
  const view = staffView({
    reports,
    resources: [],
    incidents: serverRun.incidents,
    tasks: [],
    now: NOW,
  });
  expect(view.local).toBe(false);
});

it('lists distinct roster devices by name, with the short id when needed', () => {
  expect(
    knownVolunteers(
      [
        { deviceId: 'dev-bbbb1234', at: 1 },
        { deviceId: 'dev-aaaa9z9z', name: 'Anna', lat: 52.2, lon: 21, at: 1 },
        { deviceId: 'dev-bbbb1234', at: 2 },
        { deviceId: 'dev-cccc5678', name: 'Anna', at: 1 },
      ],
      'Volunteer',
    ),
  ).toEqual([
    { deviceId: 'dev-cccc5678', name: 'Anna · 5678' },
    { deviceId: 'dev-aaaa9z9z', name: 'Anna · 9Z9Z', lat: 52.2, lon: 21 },
    { deviceId: 'dev-bbbb1234', name: 'Volunteer 1234' },
  ]);
  expect(shortDeviceId('abcdefgh')).toBe('EFGH');
});

it('ranks volunteers nearest to the incident first, unknown locations last', () => {
  const incident = { lat: 52.2, lon: 21 };
  const ranked = rankVolunteers(
    [
      { deviceId: 'a', name: 'Zofia' },
      { deviceId: 'b', name: 'Far', lat: 52.21, lon: 21 },
      { deviceId: 'c', name: 'Near', lat: 52.201, lon: 21 },
      { deviceId: 'd', name: 'Adam' },
    ],
    incident,
  );
  expect(ranked.map((v) => v.name)).toEqual(['Near', 'Far', 'Adam', 'Zofia']);
  expect(ranked[0]!.distanceM).toBeGreaterThan(100);
  expect(ranked[0]!.distanceM).toBeLessThan(120);
  expect(ranked[2]!.distanceM).toBeUndefined();
});

describe('dashboard wording', () => {
  const base: Incident = {
    id: 'i1',
    category: 'flood',
    reportIds: ['r1'],
    lat: 52.2,
    lon: 21,
    credibility: 0.5,
    status: 'probable',
    priority: 1,
    firstSeen: NOW,
    lastSeen: NOW,
  };
  const task = (state: 'open' | 'taken' | 'done' | 'cancelled') => ({
    id: 't-' + state,
    title: 'x',
    priority: 1,
    incidentId: 'i1',
    state,
  });

  it('puts open SOS first and closed incidents last', () => {
    const sos = { ...base, id: 's', category: 'sos_trapped' as const };
    const closed = { ...base, id: 'c', status: 'resolved' as const };
    const groups = groupQueue([closed, base, sos], (i) => displayStatus(i));
    expect(groups.map((g) => g.group)).toEqual(['sos', 'review', 'closed']);
  });

  it('counts confirmed incidents as waiting for a decision on help', () => {
    const confirmed = { ...base, id: 'k', status: 'confirmed' as const };
    expect(queueCounts([base, confirmed], (i) => displayStatus(i))).toEqual({
      open: 2,
      sos: 0,
      review: 2,
      help: 0,
      closed: 0,
    });
    expect(matchesFilter('confirmed', 'review')).toBe(true);
  });

  it('leaves closed cases out of the default "open" filter', () => {
    const resolved: Incident = { ...base, id: 'c', status: 'resolved' };
    const counts = queueCounts([base, resolved], (i) => displayStatus(i));
    expect(counts.open).toBe(1);
    expect(counts.closed).toBe(1);
    for (const group of ['sos', 'review', 'confirmed', 'help'] as const) {
      expect(matchesFilter(group, 'open')).toBe(true);
    }
    expect(matchesFilter('closed', 'open')).toBe(false);
    expect(matchesFilter('closed', 'all')).toBe(true);
  });

  it('gives one next step per state', () => {
    expect(nextStep(base, [])).toBe('decide');
    expect(nextStep({ ...base, status: 'confirmed' }, [])).toBe('dispatch');
    expect(nextStep({ ...base, status: 'confirmed' }, [task('open')])).toBe('follow');
    expect(nextStep({ ...base, status: 'confirmed' }, [task('done')])).toBe('close');
    expect(nextStep({ ...base, status: 'confirmed' }, [task('cancelled')])).toBe('dispatch');
    expect(nextStep({ ...base, status: 'false_alarm' }, [])).toBe('closed');
    expect(displayStatus(base, [task('taken')])).toBe('in_progress');
  });

  it('explains scores in words and flags suspicious ones', () => {
    const fake: ScoreBreakdown = {
      independentDevices: 1,
      devices: 0.35,
      reputation: -0.14,
      proximity: -0.18,
      photo: 0,
      votes: 0,
      spam: 0,
      timeMultiplier: 0.98,
    };
    expect(explainScore(fake).map((r) => r.key)).toEqual(['oneDevice', 'badHistory', 'far']);
    expect(credibilityLevel(0.1, fake)).toBe('suspicious');
    expect(credibilityLevel(0.1)).toBe('low');
    expect(credibilityLevel(0.9)).toBe('high');
    const real = { ...fake, independentDevices: 4, reputation: 0.03, proximity: 0 };
    expect(explainScore(real)).toEqual([
      { key: 'devices', good: true, count: 4 },
      { key: 'goodHistory', good: true },
      { key: 'near', good: true },
    ]);
  });
});

describe('tallyPoints', () => {
  const point = (id: string, status: Resource['status'], ageMin: number): Resource => ({
    id,
    type: 'water',
    name: id,
    lat: 52.2,
    lon: 21,
    status,
    statusConfirmedAt: status === 'unknown' ? 0 : NOW - ageMin * 60_000,
    confirmations: status === 'unknown' ? [] : ['dev-a'],
    source: 'osm',
  });

  it('counts working, down and unchecked water points', () => {
    const tally = tallyPoints(
      [
        point('ok', 'ok', 10),
        point('queue', 'queue', 10),
        point('empty', 'empty', 10),
        point('closed', 'closed', 10),
        point('never', 'unknown', 0),
        point('old', 'ok', 6 * 60), // a 6 h old "works" is no longer reliable
        { ...point('shelter', 'ok', 10), type: 'shelter' },
      ],
      'water',
      NOW,
    );
    expect(tally).toEqual({ working: 2, down: 2, unknown: 2 });
  });
});
