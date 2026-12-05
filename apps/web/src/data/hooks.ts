/**
 * React hooks over the local DB. They re-render automatically when the data
 * changes (Dexie live queries), whether the change came from this device, the
 * server or a QR scan.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import {
  type Incident,
  type Report,
  type ReportProgress,
  reportProgress,
  type Resource,
  type ResourceType,
  type Task,
} from '@sosok/shared';
import type { BroadcastRow, ConflictRow } from './db.js';
import { core, syncEngine } from './instance.js';
import type { SyncStatus } from './sync.js';

/** Resources, optionally filtered by type (map filters "Woda", "Prąd"…). */
export function useResources(types?: readonly ResourceType[]): Resource[] | undefined {
  const key = types?.join(',') ?? '';
  return useLiveQuery(async () => {
    await core.init();
    if (!types || types.length === 0) return core.db.resources.toArray();
    return core.db.resources
      .where('type')
      .anyOf([...types])
      .toArray();
  }, [key]);
}

export function useResource(id: string | undefined): Resource | undefined {
  return useLiveQuery(async () => {
    if (!id) return undefined;
    await core.init();
    return core.db.resources.get(id);
  }, [id]);
}

/** All reports known to this device, newest first. */
export function useReports(): Report[] | undefined {
  return useLiveQuery(async () => {
    await core.init();
    return core.db.reports.orderBy('createdHlc').reverse().toArray();
  });
}

export interface MyReport extends Report {
  progress: ReportProgress;
  incidentId?: string;
}

/** Reports created on this device with their progress, newest first. */
export function useMyReports(): MyReport[] | undefined {
  return useLiveQuery(async () => {
    await core.init();
    const { db } = core;
    const mine = await db.reports.where('deviceId').equals(core.deviceId).toArray();
    if (mine.length === 0) return [];
    const reportIds = new Set(mine.map((r) => r.id));
    const queuedOps = await db.outbox.toCollection().primaryKeys();
    const queuedOplog = await db.oplog.bulkGet(queuedOps);
    const queuedReports = new Set(
      queuedOplog.filter((o) => o?.entity === 'report').map((o) => o!.entityId),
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
  });
}

/** Incidents for HQ, most urgent first. */
export function useIncidents(): Incident[] | undefined {
  return useLiveQuery(async () => {
    await core.init();
    return core.db.incidents.orderBy('priority').reverse().toArray();
  });
}

/** Tasks, highest priority first. `mine` = assigned to this device. */
export function useTasks(options: { mine?: boolean } = {}): Task[] | undefined {
  return useLiveQuery(async () => {
    await core.init();
    const all = options.mine
      ? await core.db.tasks.where('assigneeDeviceId').equals(core.deviceId).toArray()
      : await core.db.tasks.toArray();
    return all.sort((a, b) => b.priority - a.priority);
  }, [options.mine]);
}

/** Recent merge conflicts, newest first (conflicts demo screen). */
export function useConflicts(limit = 20): ConflictRow[] | undefined {
  return useLiveQuery(async () => {
    await core.init();
    return core.db.conflicts.orderBy('at').reverse().limit(limit).toArray();
  }, [limit]);
}

/** "Online / Offline / Syncing / N queued". */
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (onChange) => syncEngine.subscribe(onChange),
    () => syncEngine.getStatus(),
    () => syncEngine.getStatus(),
  );
}

/** This device's id (undefined until the DB is open). */
export function useDeviceId(): string | undefined {
  return useLiveQuery(async () => {
    await core.init();
    return core.deviceId;
  });
}

/** Verified staff announcements, newest first. */
export function useBroadcasts(limit = 20): BroadcastRow[] | undefined {
  return useLiveQuery(async () => {
    await core.init();
    return core.db.broadcasts.orderBy('seq').reverse().limit(limit).toArray();
  }, [limit]);
}
