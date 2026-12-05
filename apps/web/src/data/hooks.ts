/**
 * React hooks over the local DB. They re-render automatically when the data
 * changes (Dexie live queries), whether the change came from this device, the
 * server or a QR scan.
 *
 * Every query goes through `core.liveQuery` (see there why `core.init()` must
 * not be awaited inside a live query).
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import {
  type Incident,
  isPhotoOp,
  type Report,
  type ReportProgress,
  reportProgress,
  type Resource,
  type ResourceType,
  type Task,
} from '@sosok/shared';
import { type CounterMerge, counterMerges, counterOpIds } from './counters.js';
import type { BroadcastRow, ConflictRow } from './db.js';
import { core, syncEngine } from './instance.js';
import type { SyncStatus } from './sync.js';

/** Resources, optionally filtered by type (map filters "Woda", "Prąd"…). */
export function useResources(types?: readonly ResourceType[]): Resource[] | undefined {
  const key = types?.join(',') ?? '';
  return useLiveQuery(
    () =>
      core.liveQuery((db) =>
        !types || types.length === 0
          ? db.resources.toArray()
          : db.resources
              .where('type')
              .anyOf([...types])
              .toArray(),
      ),
    [key],
  );
}

export function useResource(id: string | undefined): Resource | undefined {
  return useLiveQuery(
    () => core.liveQuery(async (db) => (id ? db.resources.get(id) : undefined)),
    [id],
  );
}

/** All reports known to this device, newest first. */
export function useReports(): Report[] | undefined {
  return useLiveQuery(() =>
    core.liveQuery((db) => db.reports.orderBy('createdHlc').reverse().toArray()),
  );
}

export interface MyReport extends Report {
  progress: ReportProgress;
  incidentId?: string;
}

/** Reports created on this device with their progress, newest first. */
export function useMyReports(): MyReport[] | undefined {
  return useLiveQuery(() =>
    core.liveQuery(async (db) => {
      const me = await core.liveDeviceId();
      if (!me) return [];
      const mine = await db.reports.where('deviceId').equals(me).toArray();
      if (mine.length === 0) return [];
      const reportIds = new Set(mine.map((r) => r.id));
      const queuedOps = await db.outbox.toCollection().primaryKeys();
      const queuedOplog = await db.oplog.bulkGet(queuedOps);
      const queuedReports = new Set(
        queuedOplog.filter((o) => o?.entity === 'report' && !isPhotoOp(o)).map((o) => o!.entityId),
      );
      const incidents = await db.incidents.toArray();
      const incidentOf = new Map<string, Incident>();
      for (const inc of incidents) {
        for (const id of inc.reportIds) if (reportIds.has(id)) incidentOf.set(id, inc);
      }
      const incidentIds = [...new Set([...incidentOf.values()].map((i) => i.id))];
      const tasks = incidentIds.length
        ? await db.tasks.where('incidentId').anyOf(incidentIds).toArray()
        : [];
      return mine
        .sort((a, b) => (a.createdHlc < b.createdHlc ? 1 : -1))
        .map((r) => {
          const incident = incidentOf.get(r.id);
          return {
            ...r,
            incidentId: incident?.id,
            progress: reportProgress({
              queued: queuedReports.has(r.id),
              incident,
              tasks: incident ? tasks.filter((t) => t.incidentId === incident.id) : [],
            }),
          };
        });
    }),
  );
}

/** Incidents for HQ, most urgent first. */
export function useIncidents(): Incident[] | undefined {
  return useLiveQuery(() =>
    core.liveQuery((db) => db.incidents.orderBy('priority').reverse().toArray()),
  );
}

/** Tasks, highest priority first. `mine` = assigned to this device. */
export function useTasks(options: { mine?: boolean } = {}): Task[] | undefined {
  return useLiveQuery(
    () =>
      core.liveQuery(async (db) => {
        let all: Task[];
        if (options.mine) {
          const me = await core.liveDeviceId();
          all = me ? await db.tasks.where('assigneeDeviceId').equals(me).toArray() : [];
        } else {
          all = await db.tasks.toArray();
        }
        return all.sort((a, b) => b.priority - a.priority);
      }),
    [options.mine],
  );
}

/** Recent merge conflicts, newest first (conflicts demo screen). */
export function useConflicts(limit = 20): ConflictRow[] | undefined {
  return useLiveQuery(
    () => core.liveQuery((db) => db.conflicts.orderBy('at').reverse().limit(limit).toArray()),
    [limit],
  );
}

/**
 * Counters (shelter occupancy) that merged changes from several devices, with
 * each device's share (conflicts demo screen: "+5 and +5 → 10").
 */
export function useCounterMerges(): CounterMerge[] | undefined {
  return useLiveQuery(() =>
    core.liveQuery(async (db) => {
      const records = await db.records.where('entity').equals('resource').toArray();
      const opIds = counterOpIds(records);
      const ops = await db.oplog.bulkGet(opIds);
      const author = new Map(opIds.map((id, i) => [id, ops[i]?.deviceId]));
      return counterMerges(records, (id) => author.get(id));
    }),
  );
}

/** "Online / Offline / Syncing / N queued". */
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (onChange) => syncEngine.subscribe(onChange),
    () => syncEngine.getStatus(),
    () => syncEngine.getStatus(),
  );
}

/** This device's id (undefined until the identity exists). */
export function useDeviceId(): string | undefined {
  return useLiveQuery(() => core.liveQuery(() => core.liveDeviceId()));
}

/** Verified staff announcements, newest first. */
export function useBroadcasts(limit = 20): BroadcastRow[] | undefined {
  return useLiveQuery(
    () => core.liveQuery((db) => db.broadcasts.orderBy('seq').reverse().limit(limit).toArray()),
    [limit],
  );
}
