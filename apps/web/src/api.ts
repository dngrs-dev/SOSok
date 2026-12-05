/**
 * The single entry point the UI uses for data.
 *
 * It currently re-exports mocks with the contract M2 will implement in
 * `src/data/` (useResources, useMyReports, submitReport, updateResourceStatus,
 * useSyncStatus, useTasks, useIncidents, setTaskState, useDeviceId).
 * Switching to the real engine is a change to this file only.
 */
export * from './mocks/data';
export type * from './mocks/types';
