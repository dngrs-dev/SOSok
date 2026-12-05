import { expect, it } from "vitest";
import type { Incident, Resource, Task } from "../../../../../packages/shared/src/types.js";
import { confirmResourceOnSite, createIncidentTask, listVolunteerTasks, transitionVolunteerTask, type OperationClock } from "./taskLogic.js";

const incident: Incident = {
  id: "incident-a", category: "blocked_road", reportIds: ["report-a"], lat: 52.19, lon: 21,
  credibility: 0.8, status: "confirmed", priority: 3, firstSeen: 1, lastSeen: 2,
};

function clock(deviceId: string): OperationClock {
  let index = 0;
  return { deviceId, next: () => ({ hlc: ["100", ++index, deviceId].join(":"), opId: deviceId + "-" + index }) };
}

it("assigns an incident and emits monotonic state operations", () => {
  const { task, ops } = createIncidentTask({ incident, title: " Inspect road ", assigneeDeviceId: "volunteer" }, clock("hq"));
  expect(task).toMatchObject({ incidentId: incident.id, state: "open", title: "Inspect road" });
  expect(ops).toContainEqual(expect.objectContaining({ field: "state", kind: "state", value: "open" }));
  expect(new Set(ops.map((op) => op.opId)).size).toBe(ops.length);
  expect(transitionVolunteerTask(task, "take", clock("another"))).toBeUndefined();
  const volunteer = clock("volunteer");
  const taken = transitionVolunteerTask(task, "take", volunteer);
  expect(taken?.task.state).toBe("taken");
  const done = transitionVolunteerTask(taken!.task, "complete", volunteer);
  expect(done?.ops).toContainEqual(expect.objectContaining({ field: "state", kind: "state", value: "done" }));
  expect(transitionVolunteerTask(done!.task, "take", volunteer)).toBeUndefined();
  expect(transitionVolunteerTask({ ...task, state: "cancelled" }, "take", volunteer)).toBeUndefined();
});

it("sorts available work by priority, then distance, and excludes other assignees", () => {
  const cases: Task[] = [
    { id: "low", incidentId: "near", title: "Low", priority: 1, state: "open" },
    { id: "far", incidentId: "far", title: "Far", priority: 5, state: "open" },
    { id: "near", incidentId: "near", title: "Near", priority: 5, state: "taken", assigneeDeviceId: "mine" },
    { id: "other", title: "Other", priority: 10, state: "open", assigneeDeviceId: "other" },
  ];
  const locations = new Map([
    ["near", { lat: 52.19, lon: 21 }], ["far", { lat: 52.20, lon: 21 }],
  ]);
  expect(listVolunteerTasks(cases, "mine", locations.get("near"), locations).map(({ task }) => task.id))
    .toEqual(["near", "far", "low"]);
});

it("records on-site resource state, time and the confirming device", () => {
  const resource: Resource = {
    id: "water", name: "Water", type: "water", lat: 52.19, lon: 21,
    status: "unknown", statusConfirmedAt: 0, confirmations: [], source: "staff",
  };
  expect(confirmResourceOnSite(resource, "ok", 100, clock("volunteer"))).toEqual([
    expect.objectContaining({ field: "status", kind: "lww", value: "ok" }),
    expect.objectContaining({ field: "statusConfirmedAt", kind: "lww", value: 100 }),
    expect.objectContaining({ field: "confirmations", kind: "gset", value: ["volunteer"] }),
  ]);
});
