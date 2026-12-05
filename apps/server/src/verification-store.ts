/**
 * Bridge between the server op-log and the verification worker (M3).
 *
 * `read()` gives the worker plain entities (reports, resources, incidents)
 * plus the signals derived from them: staff reviews, volunteer confirmations
 * and author reputation. `replaceIncidents()` writes the result back as
 * HQ-signed ops, so incidents sync to every phone like any other change.
 *
 * The signals come from `verificationSignals` in `@sosok/shared`, which the
 * HQ dashboard uses too, so both show the same scores.
 */
import {
  type DeviceHistory,
  type GeoPoint,
  type Incident,
  projectIncident,
  projectReport,
  projectResource,
  projectTask,
  putOp,
  type Resource,
  type Task,
  type VerificationInput,
  verificationSignals,
} from '@sosok/shared';
import type { FastifyInstance } from 'fastify';

export type VerificationData = Omit<VerificationInput, 'now'>;

export interface VerificationStore {
  read(): VerificationData;
  /** Upsert incidents; only fields that changed produce ops. */
  replaceIncidents(incidents: readonly Incident[]): void;
  /**
   * Signals of the simulated scenario that real data cannot carry: earlier
   * reviews of the virtual devices and where their authors stood. Real
   * reviews win over the simulated history of the same device.
   */
  setDemoSignals(signals: DemoSignals): void;
  /** The stored demo signals, served to dashboards for their offline fallback. */
  demoSignals(): StoredDemoSignals;
}

export interface DemoSignals {
  histories: ReadonlyMap<string, DeviceHistory>;
  authorLocations: ReadonlyMap<string, GeoPoint>;
}

const META_DEMO = 'verification.demoSignals';

export interface StoredDemoSignals {
  histories: [string, DeviceHistory][];
  authorLocations: [string, GeoPoint][];
}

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

/**
 * Scores change a little on every run (time decay). Storing them to two
 * decimals keeps the worker from sending every incident to every phone each
 * minute; a change shows up once it moves the value by 0.01.
 */
function quantize(incident: Incident): Incident {
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    ...incident,
    credibility: round(incident.credibility),
    priority: round(incident.priority),
  };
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

  function demoSignals(): StoredDemoSignals {
    return store.getMeta<StoredDemoSignals>(META_DEMO) ?? { histories: [], authorLocations: [] };
  }

  return {
    read() {
      const reports = store.listRecords('report').map(projectReport).filter(defined);
      const previousIncidents = incidents();
      const tasks: Task[] = store
        .listRecords('task')
        .map((r) => projectTask(r))
        .filter(defined);

      const signals = verificationSignals({ reports, incidents: previousIncidents, tasks });
      const demo = demoSignals();
      return {
        reports,
        resources: resources(),
        previousIncidents,
        ...signals,
        histories: new Map([...demo.histories, ...signals.histories]),
        // Real author positions win over the simulated ones of the same report.
        authorLocations: new Map([...demo.authorLocations, ...signals.authorLocations]),
      };
    },

    replaceIncidents(next) {
      const current = new Map(incidents().map((i) => [i.id, i]));
      const ctx = app.hq.opContext();
      const ops = [];
      for (const computed of next) {
        const incident = quantize(computed);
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
      // Ops cannot delete. An incident that disappeared from the result (its
      // reports were merged into another one) is emptied instead: no reports,
      // no priority. Every view hides incidents without reports. Incidents
      // staff already decided on keep their reports (author reputation).
      const kept = new Set(next.map((i) => i.id));
      for (const [id, before] of current) {
        if (kept.has(id) || before.manualStatus || before.reportIds.length === 0) continue;
        ops.push(putOp(ctx, 'incident', id, { reportIds: [], priority: 0, credibility: 0 }, 2));
      }
      if (ops.length > 0) app.hq.commit(ops);
    },

    demoSignals,

    setDemoSignals(signals) {
      const current = demoSignals();
      const merged: StoredDemoSignals = {
        histories: [...new Map([...current.histories, ...signals.histories])],
        authorLocations: [...new Map([...current.authorLocations, ...signals.authorLocations])],
      };
      store.setMeta(META_DEMO, merged);
    },
  };
}
