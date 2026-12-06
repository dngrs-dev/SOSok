import type { Incident, Resource, Task } from '@/api';
import { distanceMeters, type LatLon } from '@/features/map/nearest';

export interface TaskView {
  task: Task;
  /** The point to check, for a task HQ created from a resource. */
  resource: Resource | null;
  location: LatLon | null;
  distanceM: number | null;
}

const ACTIVE: Record<Task['state'], number> = { taken: 0, open: 0, done: 1, cancelled: 2 };

/**
 * Volunteer task list (PLAN.md F8): active tasks first, then by priority
 * (highest first), then by distance from the volunteer.
 */
export function sortTasks(
  tasks: readonly Task[],
  incidents: readonly Incident[],
  resources: readonly Resource[],
  origin: LatLon | null,
): TaskView[] {
  const incById = new Map(incidents.map((i) => [i.id, i]));
  const resById = new Map(resources.map((r) => [r.id, r]));
  return tasks
    .map((task) => {
      const resource = (task.resourceId && resById.get(task.resourceId)) || null;
      const place = (task.incidentId && incById.get(task.incidentId)) || resource;
      const location = place ? { lat: place.lat, lon: place.lon } : null;
      const distanceM = location && origin ? distanceMeters(origin, location) : null;
      return { task, resource, location, distanceM };
    })
    .sort(
      (a, b) =>
        ACTIVE[a.task.state] - ACTIVE[b.task.state] ||
        b.task.priority - a.task.priority ||
        (a.distanceM ?? Number.POSITIVE_INFINITY) - (b.distanceM ?? Number.POSITIVE_INFINITY),
    );
}

/**
 * Tasks a volunteer may act on: open to anyone, or assigned to this device.
 * Tasks HQ gave to someone else stay off the list.
 */
export function tasksFor(tasks: readonly Task[], deviceId: string): Task[] {
  return tasks.filter((t) => !t.assigneeDeviceId || t.assigneeDeviceId === deviceId);
}
