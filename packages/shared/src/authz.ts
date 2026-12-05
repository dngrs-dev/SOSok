/**
 * Who may write what (PLAN.md §5.2): a manual staff decision overrides the
 * automatic score, and a cancelled task is terminal "(staff only)".
 *
 * Staff-only ops are accepted only from HQ itself (signed by the HQ key) or
 * from devices HQ registered as staff (a laptop that synced with the staff
 * token). Everybody else can report, confirm, vote, take and finish tasks.
 */
import type { Op } from './types.js';

/** Incident fields anyone may write (votes from people on site). */
const PUBLIC_INCIDENT_FIELDS = new Set(['votes']);

/** Task fields a volunteer writes when taking a task. */
const PUBLIC_TASK_FIELDS = new Set(['assigneeDeviceId']);

export function isStaffOnlyOp(op: Pick<Op, 'entity' | 'field' | 'kind' | 'value'>): boolean {
  switch (op.entity) {
    case 'incident':
      // Incidents are written by the verification worker (HQ) and by staff.
      return op.field === undefined || !PUBLIC_INCIDENT_FIELDS.has(op.field);
    case 'task':
      if (op.field === undefined) return true; // creating or rewriting a task
      if (op.field === 'state') return op.value === 'cancelled';
      return !PUBLIC_TASK_FIELDS.has(op.field);
    default:
      return false;
  }
}

/**
 * Splits ops into allowed ones and rejections, given who counts as staff.
 * `isStaffDevice` covers HQ's own device id and registered staff devices.
 */
export function partitionAuthorizedOps(
  ops: readonly Op[],
  isStaffDevice: (deviceId: string) => boolean,
): { allowed: Op[]; rejected: { opId: string; reason: string }[] } {
  const allowed: Op[] = [];
  const rejected: { opId: string; reason: string }[] = [];
  for (const op of ops) {
    if (isStaffOnlyOp(op) && !isStaffDevice(op.deviceId)) {
      rejected.push({ opId: op.opId, reason: 'staff only' });
    } else {
      allowed.push(op);
    }
  }
  return { allowed, rejected };
}
