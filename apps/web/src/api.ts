/**
 * The single entry point the UI uses for data.
 *
 * Backed by the real local-first engine (`src/data/`, M2): IndexedDB as the
 * source of truth, outbox + HTTP sync with HQ, QR/SMS channels on top.
 * `data/compat.ts` adapts the engine to the shapes the screens use.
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
  voteIncident as voteIncidentCore,
  updateResourceStatus as updateResourceStatusCore,
  useDeviceId as useDeviceIdCore,
  useIncidents as useIncidentsCore,
  useMyReports as useMyReportsCore,
  useReports as useReportsCore,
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
export { hideMyReport } from './data';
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
  syncEngine.setBatchUploads(batterySaver);
}

/** A connection good enough for photos: not 2G and no "save data" (PLAN.md F4). */
function goodConnection(): boolean {
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection;
  if (!connection) return true;
  return !connection.saveData && !['slow-2g', '2g'].includes(connection.effectiveType ?? '');
}

/** The battery and data saver holds photos and asks the server to leave others' out. */
function applyPhotoPolicy(saver: boolean): void {
  syncEngine.setPhotoPolicy(() => !useSettings.getState().batterySaver && goodConnection(), saver);
}

function boot(): void {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return;
  // Points from poi.geojson are the base; status ops from any device are
  // layered on top. Safe on every start (the file is precached offline).
  loadPoiResources()
    .then((resources) => seedResources(resources))
    .catch((err: unknown) => console.error('Failed to load POIs', err))
    .finally(markSeeded);

  const { batterySaver } = useSettings.getState();
  applySyncProfile(batterySaver);
  applyPhotoPolicy(batterySaver);
  useSettings.subscribe((state, prev) => {
    if (state.batterySaver === prev.batterySaver) return;
    applySyncProfile(state.batterySaver);
    applyPhotoPolicy(state.batterySaver);
    // Held photos can leave now.
    if (!state.batterySaver) void syncEngine.syncNow();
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
 * Status confirmation without a report. `onSite` (a volunteer standing at the
 * point) is stored as a stronger confirmation (`volunteer:<deviceId>`).
 */
export async function updateResourceStatus(
  resourceId: string,
  status: ResourceStatus,
  opts: { onSite?: boolean } = {},
): Promise<void> {
  await updateResourceStatusCore(resourceId, status, opts);
}

/** Statuses that are a problem for HQ, so they also become a report. */
const PROBLEM_STATUSES = new Set<ResourceStatus>(['empty', 'closed']);

/**
 * "Działa / Kolejka / Pusto" on a resource card (PLAN.md F2, demo step 2).
 * "Empty"/"closed" is a problem: it is sent as a `resource_status` report, so
 * it shows in "My reports" and reaches HQ verification; the report also sets
 * the resource status. "Works"/"queue" only confirm the status.
 * Returns the report when one was created.
 */
export async function reportResourceStatus(
  resource: Pick<Resource, 'id' | 'lat' | 'lon'>,
  status: ResourceStatus,
  opts: { onSite?: boolean } = {},
): Promise<Report | null> {
  if (!PROBLEM_STATUSES.has(status)) {
    await updateResourceStatus(resource.id, status, opts);
    return null;
  }
  return submitReportCore({
    category: 'resource_status',
    severity: 1,
    lat: resource.lat,
    lon: resource.lon,
    resourceId: resource.id,
    resourceStatus: status,
    onSite: opts.onSite,
  });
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

const EMPTY_REPORTS: Report[] = [];

/** Every report on this phone (own, synced, received by QR), for the problems map. */
export function useAllReports(): Report[] {
  return useReportsCore() ?? EMPTY_REPORTS;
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

/** A volunteer on site says the incident is outdated or a false alarm (PLAN.md F6). */
export function voteIncident(incidentId: string, kind: 'outdated' | 'false_alarm'): Promise<void> {
  return voteIncidentCore(incidentId, kind);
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

/** Hidden test switch on the connection icon: pretend there is no network. */
export function setTestOffline(on: boolean): void {
  syncEngine.setTestOffline(on);
}

export function useSyncStatus(): SyncStatus {
  const status = useSyncStatusCore();
  return useMemo(() => toUiSyncStatus(status), [status]);
}
