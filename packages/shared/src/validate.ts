/**
 * Validation of incoming ops (from HTTP, QR, SMS, sound) before they are
 * stored. Checks the op envelope and that the value fits the field's type
 * and merge rule.
 */
import type { z } from 'zod';
import { HLC_MAX_DRIFT_MS, parseHlc } from './hlc.js';
import { fieldKind, REPORT_PHOTO_FIELD } from './merge.js';
import { parseVote, VOTES_FIELD } from './votes.js';
import { incidentSchema, opSchema, reportSchema, resourceSchema, taskSchema } from './schemas.js';
import type { EntityKind, Op } from './types.js';

const ENTITY_SCHEMAS = {
  resource: resourceSchema,
  task: taskSchema,
  incident: incidentSchema,
  report: reportSchema,
} satisfies Record<EntityKind, z.ZodObject>;

function fieldSchema(entity: EntityKind, field: string): z.ZodType | undefined {
  const shape = ENTITY_SCHEMAS[entity].shape as Record<string, z.ZodType>;
  return Object.hasOwn(shape, field) ? shape[field] : undefined;
}

function checkFieldValue(entity: EntityKind, field: string, kind: Op['kind'], value: unknown) {
  if (field === 'id') return 'field "id" is read-only';
  const expected = fieldKind(entity, field);
  if (kind !== expected) return `field "${field}" merges with ${expected}, not ${kind}`;
  switch (kind) {
    case 'counter':
      return Number.isInteger(value) ? null : 'counter delta must be an integer';
    case 'gset': {
      const items = Array.isArray(value) ? value : [value];
      return items.every((x) => typeof x === 'string')
        ? null
        : 'gset value must be a string or string[]';
    }
    case 'state':
    case 'lww': {
      const schema = fieldSchema(entity, field);
      if (!schema) return `unknown field "${field}"`;
      const parsed = schema.safeParse(value);
      return parsed.success ? null : `invalid value for "${field}"`;
    }
    default:
      return `unsupported kind ${kind}`;
  }
}

/** Returns `null` for a valid op, otherwise a short reason. */
export function validateOp(input: unknown): string | null {
  const parsed = opSchema.safeParse(input);
  if (!parsed.success) return 'malformed op';
  const op = parsed.data as Op;
  if (!op.hlc.endsWith(`:${op.deviceId}`)) return 'hlc does not belong to deviceId';

  if (op.entity === 'report') {
    if (op.field === REPORT_PHOTO_FIELD && op.kind === 'lww') {
      const photo = reportSchema.shape.photoThumb.safeParse(op.value);
      return photo.success && typeof op.value === 'string' ? null : 'invalid photo';
    }
    if (op.kind !== 'append' || op.field !== undefined) return 'reports are append-only';
    const report = reportSchema.safeParse(op.value);
    if (!report.success) return 'invalid report';
    if (report.data.id !== op.entityId) return 'report id does not match entityId';
    if (report.data.deviceId !== op.deviceId) return 'report deviceId does not match op';
    return null;
  }
  if (op.kind === 'append') return 'append is only allowed for reports';

  if (op.field === undefined) {
    if (op.kind !== 'lww') return 'whole-entity ops must be lww';
    if (!op.value || typeof op.value !== 'object' || Array.isArray(op.value)) {
      return 'whole-entity value must be an object';
    }
    for (const [key, value] of Object.entries(op.value)) {
      if (value === undefined) continue;
      const kind = fieldKind(op.entity, key);
      const err = checkFieldValue(op.entity, key, kind, value);
      if (err) return err;
    }
    return null;
  }
  if (op.entity === 'incident' && op.field === VOTES_FIELD) {
    // A device votes only for itself: "<own deviceId>:<outdated|false_alarm>".
    const items = Array.isArray(op.value) ? op.value : [op.value];
    const own = items.every((v) => typeof v === 'string' && parseVote(v)?.deviceId === op.deviceId);
    if (!own) return "a vote must be the voter's own";
  }
  return checkFieldValue(op.entity, op.field, op.kind, op.value);
}

/**
 * Rejects an op stamped more than `HLC_MAX_DRIFT_MS` (24 h) ahead of the
 * receiver's clock. Such an op (a phone with its clock set to 2030) would
 * otherwise win every last-writer-wins field until real time caught up.
 */
export function checkClockSkew(op: Pick<Op, 'hlc'>, now: number): string | null {
  return parseHlc(op.hlc).wall > now + HLC_MAX_DRIFT_MS ? 'hlc is too far in the future' : null;
}

/**
 * Split ops into valid ones and rejections. With `now`, ops from a clock far
 * in the future are rejected too (receivers pass their own clock).
 */
export function partitionValidOps(
  inputs: readonly unknown[],
  options: { now?: number } = {},
): {
  valid: Op[];
  rejected: { opId: string; reason: string }[];
} {
  const valid: Op[] = [];
  const rejected: { opId: string; reason: string }[] = [];
  for (const input of inputs) {
    const reason =
      validateOp(input) ??
      (options.now === undefined ? null : checkClockSkew(input as Op, options.now));
    if (reason === null) valid.push(input as Op);
    else {
      const opId =
        input && typeof input === 'object' && typeof (input as Op).opId === 'string'
          ? (input as Op).opId
          : '?';
      rejected.push({ opId, reason });
    }
  }
  return { valid, rejected };
}
