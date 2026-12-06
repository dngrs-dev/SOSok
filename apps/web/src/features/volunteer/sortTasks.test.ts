import { describe, expect, it } from 'vitest';
import type { Incident, Resource, Task } from '@/api';
import { sortTasks, tasksFor } from './sortTasks';

function task(
  id: string,
  priority: number,
  state: Task['state'] = 'open',
  incidentId?: string,
): Task {
  return { id, title: id, priority, state, incidentId };
}

function incident(id: string, lat: number): Incident {
  return {
    id,
    category: 'no_water',
    reportIds: [],
    lat,
    lon: 21,
    credibility: 1,
    status: 'confirmed',
    priority: 1,
    firstSeen: 0,
    lastSeen: 0,
  };
}

describe('sortTasks', () => {
  const origin = { lat: 52.2, lon: 21 };
  const incidents = [incident('near', 52.201), incident('far', 52.25)];

  it('orders by priority, then by distance, finished tasks last', () => {
    const tasks = [
      task('done-high', 99, 'done', 'near'),
      task('low', 1, 'open', 'near'),
      task('high-far', 5, 'open', 'far'),
      task('high-near', 5, 'taken', 'near'),
      task('cancelled', 50, 'cancelled'),
    ];
    const ids = sortTasks(tasks, incidents, [], origin).map((v) => v.task.id);
    expect(ids).toEqual(['high-near', 'high-far', 'low', 'done-high', 'cancelled']);
  });

  it('computes distance when the place is known', () => {
    const [v] = sortTasks([task('a', 1, 'open', 'near')], incidents, [], origin);
    expect(v!.distanceM).toBeGreaterThan(100);
    expect(v!.distanceM).toBeLessThan(120);
    const [w] = sortTasks([task('b', 1)], incidents, [], origin);
    expect(w!.distanceM).toBeNull();
  });

  it('carries the point of a check task sent from HQ', () => {
    const point: Resource = {
      id: 'water-1',
      type: 'water',
      name: 'Studnia',
      lat: 52.202,
      lon: 21,
      status: 'unknown',
      statusConfirmedAt: 0,
      confirmations: [],
      source: 'osm',
    };
    const check: Task = { ...task('check', 1), resourceId: 'water-1' };
    const [v] = sortTasks([check], incidents, [point], origin);
    expect(v!.resource).toBe(point);
    expect(v!.distanceM).toBeGreaterThan(200);
    expect(
      sortTasks([task('x', 1, 'open', 'near')], incidents, [point], origin)[0]!.resource,
    ).toBeNull();
  });
});

describe('tasksFor', () => {
  it('keeps unassigned tasks and those assigned to this device', () => {
    const mine = { ...task('mine', 1), assigneeDeviceId: 'dev-me' };
    const other = { ...task('other', 1), assigneeDeviceId: 'dev-other' };
    const open = task('open', 1);
    expect(tasksFor([mine, other, open], 'dev-me').map((t) => t.id)).toEqual(['mine', 'open']);
  });
});
