import { describe, expect, it } from 'vitest';
import type { Incident, Report, Task } from '@sosok/shared';
import { problemPoints } from './problems';

const T = 1_764_940_800_000;
const hlc = (deviceId: string) => `${String(T).padStart(15, '0')}:00000:${deviceId}`;

function incident(id: string, extra: Partial<Incident> = {}): Incident {
  return {
    id,
    category: 'flood',
    reportIds: [`${id}-r`],
    lat: 52.2,
    lon: 21,
    credibility: 0.8,
    status: 'confirmed',
    priority: 3,
    firstSeen: T,
    lastSeen: T,
    ...extra,
  };
}

function report(id: string, extra: Partial<Report> = {}): Report {
  return {
    id,
    deviceId: 'dev',
    category: 'fire',
    severity: 2,
    lat: 52.21,
    lon: 21.01,
    createdHlc: hlc('dev'),
    channel: 'net',
    ...extra,
  };
}

describe('problemPoints', () => {
  it('shows incidents and reports no incident covers yet, once each', () => {
    const points = problemPoints(
      [incident('i1', { reportIds: ['covered'] })],
      [report('covered'), report('mine')],
    );
    expect(points.map((p) => p.id)).toEqual(['i1', 'report:mine']);
    expect(points[1]).toMatchObject({ state: 'unverified', reports: 1, lastSeen: T });
  });

  it('hides false alarms, emptied incidents and resource status reports', () => {
    const points = problemPoints(
      [
        incident('fake', { status: 'false_alarm' }),
        incident('empty', { reportIds: [] }),
        incident('res', { category: 'resource_status' }),
      ],
      [report('status', { category: 'resource_status' })],
    );
    expect(points).toEqual([]);
  });

  it('marks SOS and help on the way', () => {
    const tasks: Task[] = [
      { id: 't', incidentId: 'sos', title: 'Go', state: 'taken', priority: 9 },
    ];
    const [p] = problemPoints([incident('sos', { category: 'sos_trapped' })], [], tasks);
    expect(p).toMatchObject({ sos: true, helpOnTheWay: true });
  });
});
