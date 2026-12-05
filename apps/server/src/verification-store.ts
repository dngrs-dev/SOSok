/**
 * Bridge between the server op-log and the verification worker (M3).
 *
 * `read()` gives the worker plain entities (reports, resources, incidents)
 * plus the signals derived from them: staff reviews, volunteer confirmations
 * and author reputation. `replaceIncidents()` writes the result back as
 * HQ-signed ops, so incidents sync to every phone like any other change.
 *
 * The types are structural, so M3's `VerificationStore` interface accepts
 * this object as is.
 */
import {
  type Incident,
  type IncidentStatus,
  projectIncident,
  projectReport,
  projectResource,
  projectTask,
  putOp,
  type Report,
  type Resource,
  type Task,
} from '@sosok/shared';
import type { FastifyInstance } from 'fastify';

/** A manual staff decision on an incident (overrides scoring). */
export type IncidentReview = Extract<IncidentStatus, 'confirmed' | 'false_alarm' | 'resolved'>;

/** How often a device's reports were confirmed by staff (author reputation). */
export interface DeviceHistory {
  confirmed: number;
  reviewed: number;
}

export interface VerificationData {
  reports: Report[];
  resources: Resource[];
  previousIncidents: Incident[];
  /** incidentId → staff decision. */
  reviews: Map<string, IncidentReview>;
  /** incidentIds a volunteer handled on site (a task for it is done). */
  volunteerConfirmations: Set<string>;
  /** deviceId → reviewed / confirmed report counts. */
  histories: Map<string, DeviceHistory>;
}

export interface VerificationStore {
  read(): VerificationData;
  /** Upsert incidents; only fields that changed produce ops. */
  replaceIncidents(incidents: readonly Incident[]): void;
}

const REVIEWS = new Set<IncidentStatus>(['confirmed', 'false_alarm', 'resolved']);

/** Fields of an incident the worker computes (the staff decision is separate). */
const AUTO_FIELDS = [
  'category',
  'reportIds',
  'lat',
  'lon',
  'credibility',
  'status',
  'priority',
  'firstSeen',
  'lastSeen',
] as const satisfies readonly (keyof Incident)[];

function defined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * @param resourceBases OSM resources (from `poi.geojson`) that ops are
 *   layered on; the server only stores records for resources that changed.
 */
export function createVerificationStore(
  app: FastifyInstance,
  resourceBases: readonly Resource[] = [],
): VerificationStore {
  const { store } = app;

  function resources(): Resource[] {
    const byId = new Map(resourceBases.map((r) => [r.id, r]));
    for (const record of store.listRecords('resource')) {
      const value = projectResource(record, byId.get(record.id));
      if (value) byId.set(value.id, value);
    }
    return [...byId.values()];
  }

  function incidents(): Incident[] {
    return store
      .listRecords('incident')
      .map((r) => projectIncident(r))
      .filter(defined);
  }

  return {
    read() {
      const reports = store.listRecords('report').map(projectReport).filter(defined);
      const previousIncidents = incidents();
      const tasks: Task[] = store
        .listRecords('task')
        .map((r) => projectTask(r))
        .filter(defined);

      const reviews = new Map<string, IncidentReview>();
      for (const incident of previousIncidents) {
        if (incident.manualStatus && REVIEWS.has(incident.manualStatus)) {
          reviews.set(incident.id, incident.manualStatus as IncidentReview);
        }
      }

      const volunteerConfirmations = new Set<string>();
      for (const task of tasks) {
        if (task.incidentId && task.state === 'done') volunteerConfirmations.add(task.incidentId);
      }

      // Reputation: of a device's reports that staff reviewed (confirmed or
      // false alarm), how many were confirmed.
      const authorOf = new Map(reports.map((r) => [r.id, r.deviceId]));
      const histories = new Map<string, DeviceHistory>();
      for (const incident of previousIncidents) {
        const review = reviews.get(incident.id);
        if (review !== 'confirmed' && review !== 'false_alarm') continue;
        for (const reportId of incident.reportIds) {
          const deviceId = authorOf.get(reportId);
          if (!deviceId) continue;
          const h = histories.get(deviceId) ?? { confirmed: 0, reviewed: 0 };
          h.reviewed += 1;
          if (review === 'confirmed') h.confirmed += 1;
          histories.set(deviceId, h);
        }
      }

      return {
        reports,
        resources: resources(),
        previousIncidents,
        reviews,
        volunteerConfirmations,
        histories,
      };
    },

    replaceIncidents(next) {
      const current = new Map(incidents().map((i) => [i.id, i]));
      const ctx = app.hq.opContext();
      const ops = [];
      for (const incident of next) {
        const before = current.get(incident.id);
        const changed: Partial<Incident> = {};
        for (const field of AUTO_FIELDS) {
          // The stored `status` is the effective one (manual wins); compare
          // against the automatic value only when staff has not decided.
          if (field === 'status' && before?.manualStatus) continue;
          if (!before || !same(before[field], incident[field])) {
            (changed as Record<string, unknown>)[field] = incident[field];
          }
        }
        if (Object.keys(changed).length > 0)
          ops.push(putOp(ctx, 'incident', incident.id, changed, 2));
      }
      // Incidents that disappeared from the result are left as they are: ops
      // cannot delete, and the worker keeps ids stable across runs.
      if (ops.length > 0) app.hq.commit(ops);
    },
  };
}
