/**
 * Public data API for the UI and other modules (M1, M3, M4).
 *
 * Actions:   core.submitReport, core.updateResourceStatus, core.changeOccupancy,
 *            core.createTask, core.takeTask, core.assignTask, core.completeTask,
 *            core.cancelTask, core.decideIncident, core.putIncident,
 *            core.seedResources
 * Channels:  core.importOps, core.exportOpsSince, core.getPeerVector,
 *            core.importBroadcast (verifies the HQ signature), core.getHq
 * Hooks:     useResources, useResource, useReports, useMyReports, useIncidents,
 *            useTasks, useConflicts, useCounterMerges, useBroadcasts, useSyncStatus,
 *            useDeviceId
 * Sync:      syncEngine.start(), syncEngine.syncNow(), syncEngine.setInterval(ms)
 * Server:    apiUrl('/api/…') for direct calls (staff broadcast, verification)
 */
export { core, syncEngine } from './instance.js';
export { apiUrl } from './apiUrl.js';
export * from './hooks.js';
export type { ApplyResult, HqInfo, NewReport, NewTask } from './core.js';
export type { BroadcastRow, ConflictRow, OpSource } from './db.js';
export type { CounterMerge } from './counters.js';
export type { Connection, SyncStatus } from './sync.js';

import { core, syncEngine } from './instance.js';

// Convenience bindings so components can import actions directly.
export async function setVolunteerAvailable(available: boolean): Promise<void> {
  await core.setVolunteerAvailable(available);
  void syncEngine.syncNow();
}

export async function setVolunteerName(name: string): Promise<void> {
  await core.setVolunteerName(name);
  void syncEngine.syncNow();
}

export async function updateVolunteerLocation(position: {
  lat: number;
  lon: number;
}): Promise<void> {
  await core.updateVolunteerLocation(position);
  void syncEngine.syncNow();
}

export const hideMyReport = core.hideMyReport.bind(core);

/** Demo room: forget this device's data and download the current data set. */
export async function resetLocalData(): Promise<void> {
  await core.resetLocalData();
  await syncEngine.syncNow();
}

/** Id of the data set this device holds (after a demo reset), if any. */
export async function currentDataset(): Promise<string | undefined> {
  return core.db.getMeta<string>('sync.dataset');
}
export const submitReport = core.submitReport.bind(core);
export const updateResourceStatus = core.updateResourceStatus.bind(core);
export const changeOccupancy = core.changeOccupancy.bind(core);
export const createTask = core.createTask.bind(core);
export const takeTask = core.takeTask.bind(core);
export const assignTask = core.assignTask.bind(core);
export const completeTask = core.completeTask.bind(core);
export const cancelTask = core.cancelTask.bind(core);
export const decideIncident = core.decideIncident.bind(core);
export const voteIncident = core.voteIncident.bind(core);
export const putIncident = core.putIncident.bind(core);
export const seedResources = core.seedResources.bind(core);
export const importOps = core.importOps.bind(core);
export const exportOpsSince = core.exportOpsSince.bind(core);
export const getPeerVector = core.getPeerVector.bind(core);
export const importBroadcast = core.importBroadcast.bind(core);
export const importEterPacket = core.importEterPacket.bind(core);
