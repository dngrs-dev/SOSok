import type { Broadcast, Incident, Op } from "../../../../../packages/shared/src/types.js";
import type { IncidentReview } from "../../../../../packages/shared/src/verification/score.js";
import type { OperationClock } from "../volunteer/taskLogic.js";

export function reviewIncident(incident: Incident, status: IncidentReview, clock: OperationClock): Op {
  return {
    ...clock.next(),
    deviceId: clock.deviceId,
    entity: "incident",
    entityId: incident.id,
    field: "status",
    kind: "lww",
    value: status,
    priority: 1,
  };
}

export async function publishStaffBroadcast(kind: Broadcast["kind"], message: string): Promise<void> {
  const response = await fetch("/api/broadcast", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, payload: { message } }),
  });

  if (!response.ok) throw new Error("Broadcast could not be published");
}
