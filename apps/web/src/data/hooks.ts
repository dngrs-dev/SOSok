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
  type Report,
  type Resource,
  type ResourceType,
  type Task,
  type VolunteerPresence,
} from '@sosok/shared';
import { type CounterMerge, counterMerges, counterOpIds } from './counters.js';
import type { BroadcastRow, ConflictRow } from './db.js';
import { META_VOLUNTEER_ACK, META_VOLUNTEER_PRESENCE } from './core.js';
import { core, syncEngine } from './instance.js';
import { readMyReports } from './myReports.js';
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

/** Reports created on this device with their progress, newest first. */
export function useMyReports() {
  return useLiveQuery(() =>
    core.liveQuery(async (db) => {
      const me = await core.liveDeviceId();
      if (!me) return [];
      return readMyReports(db, me);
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

/** The name this volunteer gave HQ, `''` when none, `undefined` while loading. */
export function useVolunteerName(): string | undefined {
  return useLiveQuery(() =>
    core.liveQuery(async (db) => {
      const presence = await db.getMeta<VolunteerPresence>(META_VOLUNTEER_PRESENCE);
      return presence?.name ?? '';
    }),
  );
}

export function useVolunteerAvailability() {
  return useLiveQuery(() =>
    core.liveQuery(async (db) => {
      const presence = await db.getMeta<VolunteerPresence>(META_VOLUNTEER_PRESENCE);
      if (!presence?.available) return undefined;
      const ack = await db.getMeta<string>(META_VOLUNTEER_ACK);
      return ack === presence.hlc ? 'registered' : 'pending';
    }),
  );
}

/** Verified staff announcements, newest first. */
export function useBroadcasts(limit = 20): BroadcastRow[] | undefined {
  return useLiveQuery(
    () => core.liveQuery((db) => db.broadcasts.orderBy('seq').reverse().limit(limit).toArray()),
    [limit],
  );
}
