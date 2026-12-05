/**
 * Projection of merged records into the domain types from `types.ts`.
 *
 * OSM resources are not created by ops: their base data ships in
 * `poi.geojson`. Pass it as `base` and the ops are layered on top.
 */
import {
  counterValue,
  CONFIRMATIONS_PREFIX,
  type EntityRecord,
  REPORT_PHOTO_FIELD,
} from './merge.js';
import { incidentSchema, reportSchema, resourceSchema, taskSchema } from './schemas.js';
import type { EntityKind, EntityMap, Incident, Report, Resource, Task } from './types.js';

function overlay(record: EntityRecord, base: object | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(base as Record<string, unknown> | undefined) };
  for (const [name, f] of Object.entries(record.fields)) {
    switch (f.k) {
      case 'lww':
        out[name] = f.v;
        break;
      case 'counter': {
        const start = typeof out[name] === 'number' ? (out[name] as number) : 0;
        out[name] = start + counterValue(f);
        break;
      }
      case 'gset': {
        const start = Array.isArray(out[name]) ? (out[name] as string[]) : [];
        out[name] = [...new Set([...start, ...f.items])].sort();
        break;
      }
      case 'state':
        out[name] = f.v;
        break;
    }
  }
  out.id = record.id;
  return out;
}

export function projectResource(record: EntityRecord, base?: Resource): Resource | undefined {
  const raw = overlay(record, base);
  // Confirmations count only for the current status (`confirmations.<status>`).
  const status = raw.status as string | undefined;
  const confirmations = new Set<string>(Array.isArray(raw.confirmations) ? raw.confirmations : []);
  for (const key of Object.keys(raw)) {
    if (!key.startsWith(CONFIRMATIONS_PREFIX)) continue;
    const forStatus = key.slice(CONFIRMATIONS_PREFIX.length);
    if (forStatus === status) for (const d of raw[key] as string[]) confirmations.add(d);
    delete raw[key];
  }
  raw.confirmations = [...confirmations].sort();
  raw.statusConfirmedAt ??= 0;
  const parsed = resourceSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export function projectTask(record: EntityRecord, base?: Task): Task | undefined {
  const raw = overlay(record, base);
  raw.state ??= 'open';
  const parsed = taskSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export function projectIncident(record: EntityRecord, base?: Incident): Incident | undefined {
  const raw = overlay(record, base);
  // A manual staff decision overrides automatic scoring.
  if (raw.manualStatus) raw.status = raw.manualStatus;
  const parsed = incidentSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export function projectReport(record: EntityRecord): Report | undefined {
  if (!record.appended) return undefined;
  const parsed = reportSchema.safeParse(record.appended.v);
  if (!parsed.success || parsed.data.id !== record.id) return undefined;
  // The photo arrives as its own op; only the report's author may attach one.
  const photo = record.fields[REPORT_PHOTO_FIELD];
  if (
    photo?.k === 'lww' &&
    photo.deviceId === parsed.data.deviceId &&
    typeof photo.v === 'string'
  ) {
    return { ...parsed.data, photoThumb: photo.v };
  }
  return parsed.data;
}

/** Project any record by its entity kind. Returns undefined if incomplete. */
export function projectEntity<K extends EntityKind>(
  record: EntityRecord & { entity: K },
  base?: EntityMap[K],
): EntityMap[K] | undefined {
  switch (record.entity) {
    case 'resource':
      return projectResource(record, base as Resource | undefined) as EntityMap[K] | undefined;
    case 'task':
      return projectTask(record, base as Task | undefined) as EntityMap[K] | undefined;
    case 'incident':
      return projectIncident(record, base as Incident | undefined) as EntityMap[K] | undefined;
    case 'report':
      return projectReport(record) as EntityMap[K] | undefined;
    default:
      return undefined;
  }
}
