import { ulid } from "ulid";
import type { Incident, Op, Resource, ResourceStatus, Task } from "../../../../../packages/shared/src/types.js";
import { distanceMeters, type GeoPoint } from "../../../../../packages/shared/src/verification/cluster.js";

export interface OperationClock {
  deviceId: string;
  next(): Pick<Op, "opId" | "hlc">;
}

type Fields = Partial<Task>;

function taskOperations(taskId: string, fields: Fields, clock: OperationClock): Op[] {
  return Object.entries(fields).map(([field, value]) => ({
    ...clock.next(),
    deviceId: clock.deviceId,
    entity: "task",
    entityId: taskId,
    field,
    kind: field === "state" ? "state" : "lww",
    value,
    priority: 1,
  }));
}

export function createIncidentTask(input: {
  incident: Incident;
  title: string;
  assigneeDeviceId: string;
}, clock: OperationClock): { task: Task; ops: Op[] } {
  const { incident, assigneeDeviceId } = input;
  const title = input.title.trim();
  if (!title || !assigneeDeviceId.trim()) throw new Error("Task title and assignee are required");

  const fields: Fields = { title, assigneeDeviceId, incidentId: incident.id, priority: incident.priority, state: "open" };
  const id = ulid();

  const task: Task = {
    id,
    title,
    assigneeDeviceId,
    incidentId: incident.id,
    priority: incident.priority,
    state: "open",
  };
  return { task, ops: taskOperations(id, fields, clock) };
}

export function transitionVolunteerTask(
  task: Task,
  action: "take" | "complete",
  clock: OperationClock,
): { task: Task; ops: Op[] } | undefined {
  if (task.assigneeDeviceId && task.assigneeDeviceId !== clock.deviceId) return undefined;
  if (action === "take" && task.state === "open") {
    const update: Fields = task.assigneeDeviceId
      ? { state: "taken" }
      : { assigneeDeviceId: clock.deviceId, state: "taken" };
    return { task: { ...task, ...update }, ops: taskOperations(task.id, update, clock) };
  }
  if (action === "complete" && task.state === "taken" && task.assigneeDeviceId === clock.deviceId) {
    return { task: { ...task, state: "done" }, ops: taskOperations(task.id, { state: "done" }, clock) };
  }
  return undefined;
}

export function listVolunteerTasks(
  tasks: readonly Task[],
  deviceId: string,
  location?: GeoPoint,
  locations?: ReadonlyMap<string, GeoPoint>,
): { task: Task; distanceM?: number }[] {
  return tasks
    .filter((task) => (task.state === "open" || task.state === "taken")
      && (!task.assigneeDeviceId || task.assigneeDeviceId === deviceId))
    .map((task) => {
      const target = locations?.get(task.resourceId ?? task.incidentId ?? "");
      return { task, distanceM: location && target ? distanceMeters(location, target) : undefined };
    })
    .sort((a, b) => {
      const priority = b.task.priority - a.task.priority;
      if (priority) return priority;
      if (a.distanceM === undefined) return b.distanceM === undefined ? a.task.id.localeCompare(b.task.id) : 1;
      if (b.distanceM === undefined) return -1;
      return a.distanceM - b.distanceM || a.task.id.localeCompare(b.task.id);
    });
}

export function confirmResourceOnSite(
  resource: Resource,
  status: ResourceStatus,
  confirmedAt: number,
  clock: OperationClock,
): Op[] {
  const fields = [
    { field: "status", value: status, kind: "lww" },
    { field: "statusConfirmedAt", value: confirmedAt, kind: "lww" },
    { field: "confirmations", value: [clock.deviceId], kind: "gset" },
  ] as const;

  return fields.map(({ field, value, kind }) => ({
    ...clock.next(),
    deviceId: clock.deviceId,
    entity: "resource",
    entityId: resource.id,
    field,
    kind,
    value,
    priority: 1,
  }));
}
