import {
  createMokotowScenario,
  type Incident,
  type ScoreBreakdown,
  verifyIncidents,
} from '@sosok/shared';
import { describe, expect, it } from 'vitest';
import { knownVolunteers, serverCaughtUp, shortDeviceId, staffView } from './model';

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

it('lists volunteers who were given or took a task', () => {
  const task = (id: string, assigneeDeviceId?: string) => ({
    id,
    title: 't',
    state: 'open' as const,
    priority: 1,
    assigneeDeviceId,
  });
  expect(
    knownVolunteers(
      [task('1', 'dev-bbbb1234'), task('2'), task('3', 'dev-aaaa9z9z'), task('4', 'dev-bbbb1234')],
      'Volunteer',
    ),
  ).toEqual([
    { deviceId: 'dev-aaaa9z9z', name: 'Volunteer 9Z9Z' },
    { deviceId: 'dev-bbbb1234', name: 'Volunteer 1234' },
  ]);
  expect(shortDeviceId('abcdefgh')).toBe('EFGH');
});
