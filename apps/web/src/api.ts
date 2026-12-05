/**
 * The single entry point the UI uses for data.
 *
 * Backed by the real local-first engine (`src/data/`, M2): IndexedDB as the
 * source of truth, outbox + HTTP sync with HQ, QR/SMS channels on top. The
 * shapes match the mocks the screens were built with (`src/mocks/`), so no
 * screen had to change.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { loadPoiResources } from '@/features/map/poi';
import { useSettings } from '@/ui/settings';
import {
  cancelTask,
  changeOccupancy as changeOccupancyCore,
  completeTask,
  seedResources,
  submitReport as submitReportCore,
  syncEngine,
  takeTask,
  updateResourceStatus as updateResourceStatusCore,
  useDeviceId as useDeviceIdCore,
  useIncidents as useIncidentsCore,
  useMyReports as useMyReportsCore,
  useResources as useResourcesCore,
  useSyncStatus as useSyncStatusCore,
  useTasks as useTasksCore,
} from './data';
import {
  syncProfile,
  toUiMyReport,
  toUiSyncStatus,
  type UiMyReport,
  type UiReportProgress,
  type UiSyncStatus,
} from './data/compat';
import type { NewReport } from './data';
import type { Incident, Report, Resource, ResourceStatus, Task, TaskState } from '@sosok/shared';

export type {
  Incident,
  IncidentStatus,
  Report,
  ReportCategory,
  Resource,
  ResourceStatus,
  ResourceType,
  Task,
  TaskState,
} from '@sosok/shared';
export type { NewReport };
export type ReportProgress = UiReportProgress;
export type MyReport = UiMyReport;
export type SyncStatus = UiSyncStatus;

/* ------------------------------------------------------------------ */
/* Start-up: OSM resources, sync engine, battery saver                 */
/* ------------------------------------------------------------------ */

let seeded = false;
const seededListeners = new Set<() => void>();

function markSeeded(): void {
  seeded = true;
  for (const l of seededListeners) l();
}

function applySyncProfile(batterySaver: boolean): void {
  const { intervalMs, live } = syncProfile(batterySaver);
  syncEngine.setInterval(intervalMs);
  syncEngine.setLive(live);
}

function boot(): void {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return;
  // Points from poi.geojson are the base; status ops from any device are
  // layered on top. Safe on every start (the file is precached offline).
  loadPoiResources()
    .then((resources) => seedResources(resources))
    .catch((err: unknown) => console.error('Failed to load POIs', err))
    .finally(markSeeded);

  applySyncProfile(useSettings.getState().batterySaver);
  useSettings.subscribe((state, prev) => {
    if (state.batterySaver !== prev.batterySaver) applySyncProfile(state.batterySaver);
  });
  syncEngine.start();
}

boot();

function useSeeded(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      seededListeners.add(onChange);
      return () => seededListeners.delete(onChange);
    },
    () => seeded,
    () => seeded,
  );
}

/* ------------------------------------------------------------------ */
/* Resources                                                            */
/* ------------------------------------------------------------------ */

/** All resources; `null` while the first load is still running. */
export function useResources(): Resource[] | null {
  const resources = useResourcesCore();
  const ready = useSeeded();
  if (!resources) return null;
  // On the very first start the DB is empty until poi.geojson is seeded.
  if (resources.length === 0 && !ready) return null;
  return resources;
}

/**
 * "Działa / Kolejka / Pusto". `onSite` (a volunteer standing at the point) is
 * accepted for the UI; every confirmation is stored the same way.
 */
export async function updateResourceStatus(
  resourceId: string,
  status: ResourceStatus,
  _opts: { onSite?: boolean } = {},
): Promise<void> {
  await updateResourceStatusCore(resourceId, status);
}

/**
 * People in or out of a shelter (+n / -n). Merged as a PN-counter: two
 * offline volunteers adding 5 each give 10, not 5.
 */
export async function changeOccupancy(resourceId: string, delta: number): Promise<void> {
  await changeOccupancyCore(resourceId, delta);
}

/* ------------------------------------------------------------------ */
/* Reports                                                              */
/* ------------------------------------------------------------------ */

export function useMyReports(): MyReport[] {
  const mine = useMyReportsCore();
  return useMemo(() => (mine ?? []).map(toUiMyReport), [mine]);
}

export function submitReport(input: NewReport): Promise<Report> {
  return submitReportCore(input);
}

/* ------------------------------------------------------------------ */
/* Tasks and incidents (volunteer mode)                                 */
/* ------------------------------------------------------------------ */

const EMPTY_TASKS: Task[] = [];
const EMPTY_INCIDENTS: Incident[] = [];

export function useTasks(): Task[] {
  return useTasksCore() ?? EMPTY_TASKS;
}

export function useIncidents(): Incident[] {
  return useIncidentsCore() ?? EMPTY_INCIDENTS;
}

/** Moves a task along the lattice open < taken < done (cancelled: staff only). */
export async function setTaskState(taskId: string, state: TaskState): Promise<void> {
  switch (state) {
    case 'taken':
      return takeTask(taskId);
    case 'done':
      return completeTask(taskId);
    case 'cancelled':
      return cancelTask(taskId);
    case 'open':
      // The lattice never goes back; reopening is not an operation.
      return;
  }
}

/* ------------------------------------------------------------------ */
/* Device and sync status                                               */
/* ------------------------------------------------------------------ */

export function useDeviceId(): string {
  return useDeviceIdCore() ?? '';
}

export function useSyncStatus(): SyncStatus {
  const status = useSyncStatusCore();
  return useMemo(() => toUiSyncStatus(status), [status]);
}
