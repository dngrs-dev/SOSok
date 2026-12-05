import { describe, expect, it } from 'vitest';
import type { Incident, Report, Task } from '../types.js';
import { isIncidentReview, verificationSignals } from './signals.js';

function report(id: string, deviceId: string): Report {
  return {
    id,
    deviceId,
    category: 'flood',
    severity: 2,
    lat: 52.2,
    lon: 21,
    createdHlc: '000001764940800000:0000:' + deviceId,
    channel: 'net',
  };
}

function incident(id: string, reportIds: string[], manualStatus?: Incident['status']): Incident {
  return {
    id,
    category: 'flood',
    reportIds,
    lat: 52.2,
    lon: 21,
    credibility: 0.5,
    status: manualStatus ?? 'probable',
    manualStatus,
    priority: 1,
    firstSeen: 0,
    lastSeen: 0,
  };
}

function task(id: string, incidentId: string | undefined, state: Task['state']): Task {
  return { id, incidentId, title: 't', state, priority: 1 };
}

describe('verificationSignals', () => {
  it('reads staff reviews from manualStatus and ignores automatic statuses', () => {
    const { reviews } = verificationSignals({
      reports: [],
      incidents: [
        incident('i1', [], 'false_alarm'),
        incident('i2', []),
        incident('i3', [], 'probable'),
        incident('i4', [], 'resolved'),
      ],
      tasks: [],
    });
    expect([...reviews]).toEqual([
      ['i1', 'false_alarm'],
      ['i4', 'resolved'],
    ]);
  });

  it('counts an incident as confirmed on site only when its task is done', () => {
    const { volunteerConfirmations } = verificationSignals({
      reports: [],
      incidents: [],
      tasks: [
        task('t1', 'i1', 'done'),
        task('t2', 'i2', 'taken'),
        task('t3', undefined, 'done'),
        task('t4', 'i3', 'cancelled'),
      ],
    });
    expect([...volunteerConfirmations]).toEqual(['i1']);
  });

  it('builds author reputation from confirmed and false-alarm reviews only', () => {
    const { histories } = verificationSignals({
      reports: [report('r1', 'dev-a'), report('r2', 'dev-a'), report('r3', 'dev-b')],
      incidents: [
        incident('i1', ['r1', 'r3'], 'confirmed'),
        incident('i2', ['r2'], 'false_alarm'),
        incident('i3', ['r3'], 'resolved'),
        incident('i4', ['unknown-report'], 'confirmed'),
      ],
      tasks: [],
    });
    expect(histories.get('dev-a')).toEqual({ confirmed: 1, reviewed: 2 });
    expect(histories.get('dev-b')).toEqual({ confirmed: 1, reviewed: 1 });
    expect(histories.size).toBe(2);
  });

  it('recognises review values', () => {
    expect(isIncidentReview('confirmed')).toBe(true);
    expect(isIncidentReview('probable')).toBe(false);
    expect(isIncidentReview(undefined)).toBe(false);
  });
});
