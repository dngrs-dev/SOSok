/**
 * Op factories. Every module creates ops through these, so merge rules,
 * field names and priorities stay consistent across client and server.
 */
import { ulid } from 'ulid';
import { CONFIRMATIONS_PREFIX, REPORT_PHOTO_FIELD } from './merge.js';
import { formatVote, VOTES_FIELD, type VoteKind } from './votes.js';
import type {
  EntityKind,
  EntityMap,
  IncidentStatus,
  Op,
  OpPriority,
  Report,
  ReportCategory,
  ResourceStatus,
  TaskState,
} from './types.js';

export interface OpContext {
  deviceId: string;
  /** Returns a fresh HLC string for every call (e.g. `HlcClock.next`). */
  nextHlc: () => string;
  /** Id generator; defaults to ULID. Injectable for tests. */
  newId?: () => string;
}

/** Highest-priority (SOS) categories. */
export const SOS_CATEGORIES: readonly ReportCategory[] = ['sos_medical', 'sos_trapped'];

/** 0 = SOS / threat to life, 1 = urgent, 2 = normal, 3 = minor. */
export function reportPriority(report: Pick<Report, 'category' | 'severity'>): OpPriority {
  if (report.severity === 3 || SOS_CATEGORIES.includes(report.category)) return 0;
  if (report.severity === 2) return 1;
  return 2;
}

function base(
  ctx: OpContext,
  entity: EntityKind,
  entityId: string,
  priority: OpPriority,
): Pick<Op, 'opId' | 'hlc' | 'deviceId' | 'entity' | 'entityId' | 'priority'> {
  return {
    opId: (ctx.newId ?? ulid)(),
    hlc: ctx.nextHlc(),
    deviceId: ctx.deviceId,
    entity,
    entityId,
    priority,
  };
}

/** Append a new (immutable) report. */
export function reportOp(ctx: OpContext, report: Report): Op {
  return {
    ...base(ctx, 'report', report.id, reportPriority(report)),
    kind: 'append',
    value: report,
  };
}

/**
 * Attach a photo to a report as its own op at priority 3 (PLAN.md §5.2, F4):
 * the report goes first, the photo only when the connection allows it.
 */
export function reportPhotoOp(ctx: OpContext, reportId: string, photoThumb: string): Op {
  return {
    ...base(ctx, 'report', reportId, 3),
    field: REPORT_PHOTO_FIELD,
    kind: 'lww',
    value: photoThumb,
  };
}

/** True for the separate photo op of a report. */
export function isPhotoOp(op: Pick<Op, 'entity' | 'field'>): boolean {
  return op.entity === 'report' && op.field === REPORT_PHOTO_FIELD;
}

/** Create or overwrite several fields of an entity at once (LWW per field). */
export function putOp<K extends Exclude<EntityKind, 'report'>>(
  ctx: OpContext,
  entity: K,
  entityId: string,
  value: Partial<EntityMap[K]>,
  priority: OpPriority = 2,
): Op {
  const { id: _id, ...fields } = value as Partial<EntityMap[K]> & { id?: string };
  return { ...base(ctx, entity, entityId, priority), kind: 'lww', value: fields };
}

/** Marks a confirmation made on site by a volunteer: `volunteer:<deviceId>`. */
export const VOLUNTEER_CONFIRMATION_PREFIX = 'volunteer:';

/** True for a confirmation a volunteer made while standing at the point. */
export function isVolunteerConfirmation(confirmation: string): boolean {
  return confirmation.startsWith(VOLUNTEER_CONFIRMATION_PREFIX);
}

/**
 * Report the status of a resource ("works / queue / empty"): sets the status
 * (LWW), refreshes `statusConfirmedAt` and adds this device to the
 * confirmations of that status (G-set). A volunteer on site is recorded as
 * `volunteer:<deviceId>`, a stronger signal for status ageing (PLAN.md F8).
 */
export function resourceStatusOps(
  ctx: OpContext,
  resourceId: string,
  status: ResourceStatus,
  now: number,
  options: { onSite?: boolean } = {},
): Op[] {
  const confirmer = options.onSite
    ? `${VOLUNTEER_CONFIRMATION_PREFIX}${ctx.deviceId}`
    : ctx.deviceId;
  return [
    { ...base(ctx, 'resource', resourceId, 1), field: 'status', kind: 'lww', value: status },
    {
      ...base(ctx, 'resource', resourceId, 1),
      field: 'statusConfirmedAt',
      kind: 'lww',
      value: Math.floor(now),
    },
    {
      ...base(ctx, 'resource', resourceId, 1),
      field: `${CONFIRMATIONS_PREFIX}${status}`,
      kind: 'gset',
      value: confirmer,
    },
  ];
}

/** "Outdated" / "false alarm" vote on an incident by someone on site (G-set). */
export function incidentVoteOp(ctx: OpContext, incidentId: string, kind: VoteKind): Op {
  return {
    ...base(ctx, 'incident', incidentId, 1),
    field: VOTES_FIELD,
    kind: 'gset',
    value: formatVote(ctx.deviceId, kind),
  };
}

/** Change shelter occupancy by `delta` people (PN-counter). */
export function occupancyOp(ctx: OpContext, resourceId: string, delta: number): Op {
  if (!Number.isInteger(delta) || delta === 0)
    throw new RangeError('delta must be a non-zero integer');
  return {
    ...base(ctx, 'resource', resourceId, 2),
    field: 'occupancy',
    kind: 'counter',
    value: delta,
  };
}

/**
 * Move a task through the lattice. Taking a task also records the assignee
 * (LWW: if two volunteers take it offline, the later one wins).
 */
export function taskStateOps(
  ctx: OpContext,
  taskId: string,
  state: TaskState,
  assigneeDeviceId?: string,
): Op[] {
  const ops: Op[] = [
    { ...base(ctx, 'task', taskId, 1), field: 'state', kind: 'state', value: state },
  ];
  if (assigneeDeviceId !== undefined) {
    ops.push({
      ...base(ctx, 'task', taskId, 1),
      field: 'assigneeDeviceId',
      kind: 'lww',
      value: assigneeDeviceId,
    });
  }
  return ops;
}

/** Manual staff decision on an incident; overrides automatic scoring. */
export function incidentDecisionOp(ctx: OpContext, incidentId: string, status: IncidentStatus): Op {
  return {
    ...base(ctx, 'incident', incidentId, 1),
    field: 'manualStatus',
    kind: 'lww',
    value: status,
  };
}
