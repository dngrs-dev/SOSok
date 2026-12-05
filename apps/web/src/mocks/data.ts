/**
 * Mock implementation of the UI data API that M2 will provide in `src/data/`
 * (PLAN.md §7 M1: "Until they exist, works on mocks with the same types").
 *
 * It keeps everything in localStorage, so reports survive a reload in
 * airplane mode, and simulates a send queue that drains when the browser
 * reports it is online. Swap `src/api.ts` to the real hooks when M2 is ready.
 */
import { useEffect, useMemo } from 'react';
import { ulid } from 'ulid';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { loadPoiResources } from '@/features/map/poi';
import type {
  Incident,
  Report,
  ReportCategory,
  Resource,
  ResourceStatus,
  Task,
  TaskState,
} from './types';

/** Delivery and handling state of one of my reports, as shown in "My reports". */
export type ReportProgress = 'queued' | 'sent' | 'verified' | 'in_progress' | 'resolved';

export interface MyReport {
  report: Report;
  progress: ReportProgress;
  createdAt: number;
}

export interface NewReport {
  category: ReportCategory;
  severity: 1 | 2 | 3;
  lat: number;
  lon: number;
  accuracyM?: number;
  text?: string;
  resourceId?: string;
  resourceStatus?: ResourceStatus;
  photoThumb?: string;
}

export interface SyncStatus {
  online: boolean;
  syncing: boolean;
  /** Operations waiting in the outbox. */
  queued: number;
}

interface ResourcePatch {
  status: ResourceStatus;
  statusConfirmedAt: number;
  confirmations: string[];
}

interface MockState {
  deviceId: string;
  reports: MyReport[];
  resourcePatches: Record<string, ResourcePatch>;
  tasks: Task[];
  incidents: Incident[];
  /** Ids of operations not yet "sent" (reports, status updates, task changes). */
  outbox: string[];
}

const MIN = 60_000;

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Mokotów demo incidents and tasks (scenario "Blackout in Mokotów"). */
function seedIncidents(now: number): Incident[] {
  const base = (
    id: string,
    category: ReportCategory,
    lat: number,
    lon: number,
    minAgo: number,
  ) => ({
    id,
    category,
    reportIds: [],
    lat,
    lon,
    credibility: 0.82,
    status: 'confirmed' as const,
    priority: 0,
    firstSeen: now - minAgo * MIN,
    lastSeen: now - minAgo * MIN,
  });
  return [
    { ...base('inc-1', 'no_water', 52.1935, 21.0346, 25), priority: 7 },
    { ...base('inc-2', 'sos_medical', 52.2003, 21.0245, 8), priority: 10 },
    { ...base('inc-3', 'blocked_road', 52.1879, 21.0213, 40), priority: 4 },
    { ...base('inc-4', 'no_power', 52.2061, 21.0412, 60), priority: 3 },
  ];
}

function seedTasks(): Task[] {
  return [
    {
      id: 'task-1',
      incidentId: 'inc-2',
      title: 'Senior bez prądu do koncentratora tlenu — ul. Odyńca 12',
      state: 'open',
      priority: 10,
    },
    {
      id: 'task-2',
      incidentId: 'inc-1',
      title: 'Dostarcz 20 l wody — ul. Puławska 120',
      state: 'open',
      priority: 7,
    },
    {
      id: 'task-3',
      incidentId: 'inc-3',
      title: 'Oznacz zablokowaną drogę — ul. Woronicza',
      state: 'open',
      priority: 4,
    },
    {
      id: 'task-4',
      incidentId: 'inc-4',
      title: 'Sprawdź agregat przy szkole — ul. Wiktorska 73',
      state: 'open',
      priority: 3,
    },
  ];
}

const useMock = create<MockState>()(
  persist(
    (): MockState => ({
      deviceId: `dev-${ulid().slice(-10).toLowerCase()}`,
      reports: [],
      resourcePatches: {},
      tasks: seedTasks(),
      incidents: seedIncidents(Date.now()),
      outbox: [],
    }),
    { name: 'sosok-mock-data', version: 1 },
  ),
);

/* ------------------------------------------------------------------ */
/* Connectivity and the simulated send queue                            */
/* ------------------------------------------------------------------ */

interface NetState {
  online: boolean;
  syncing: boolean;
}

const useNet = create<NetState>(() => ({
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  syncing: false,
}));

let flushTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleFlush(): void {
  if (flushTimer || !useNet.getState().online || useMock.getState().outbox.length === 0) return;
  useNet.setState({ syncing: true });
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    if (!useNet.getState().online) {
      useNet.setState({ syncing: false });
      return;
    }
    useMock.setState((s) => ({
      outbox: [],
      reports: s.reports.map((r) => (r.progress === 'queued' ? { ...r, progress: 'sent' } : r)),
    }));
    useNet.setState({ syncing: false });
  }, 1500);
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    useNet.setState({ online: true });
    scheduleFlush();
  });
  window.addEventListener('offline', () => useNet.setState({ online: false, syncing: false }));
  setTimeout(scheduleFlush, 1000);
}

/* ------------------------------------------------------------------ */
/* Resources                                                            */
/* ------------------------------------------------------------------ */

const usePoi = create<{ base: Resource[] | null }>(() => ({ base: null }));
let poiLoading = false;

/**
 * OSM points have no status. The mock gives them plausible, deterministic
 * statuses so the map looks like a live crisis.
 */
function withMockStatus(r: Resource, now: number): Resource {
  const h = hash(r.id);
  const bucket = h % 100;
  const status: ResourceStatus =
    bucket < 62
      ? 'ok'
      : bucket < 76
        ? 'queue'
        : bucket < 86
          ? 'empty'
          : bucket < 90
            ? 'closed'
            : 'unknown';
  if (status === 'unknown') return r;
  const confirmations = Array.from({ length: 1 + (h % 5) }, (_, i) => `mock-${(h + i) % 997}`);
  return { ...r, status, statusConfirmedAt: now - ((h >>> 8) % 300) * MIN, confirmations };
}

function ensurePoiLoaded(): void {
  if (poiLoading || usePoi.getState().base) return;
  poiLoading = true;
  loadPoiResources()
    .then((list) => {
      const now = Date.now();
      usePoi.setState({ base: list.map((r) => withMockStatus(r, now)) });
    })
    .catch((err: unknown) => {
      console.error('Failed to load POIs', err);
      usePoi.setState({ base: [] });
    })
    .finally(() => {
      poiLoading = false;
    });
}

export function useResources(): Resource[] | null {
  const base = usePoi((s) => s.base);
  const patches = useMock((s) => s.resourcePatches);
  useEffect(ensurePoiLoaded, []);
  return useMemo(
    () => (base ? base.map((r) => (patches[r.id] ? { ...r, ...patches[r.id] } : r)) : null),
    [base, patches],
  );
}

export async function updateResourceStatus(
  resourceId: string,
  status: ResourceStatus,
  _opts: { onSite?: boolean } = {},
): Promise<void> {
  const { deviceId, resourcePatches } = useMock.getState();
  const current =
    resourcePatches[resourceId] ??
    usePoi.getState().base?.find((r) => r.id === resourceId) ??
    ({ confirmations: [] } as Pick<ResourcePatch, 'confirmations'>);
  const opId = ulid();
  useMock.setState((s) => ({
    resourcePatches: {
      ...s.resourcePatches,
      [resourceId]: {
        status,
        statusConfirmedAt: Date.now(),
        confirmations: Array.from(new Set([...current.confirmations, deviceId])),
      },
    },
    outbox: [...s.outbox, opId],
  }));
  scheduleFlush();
}

/* ------------------------------------------------------------------ */
/* Reports                                                              */
/* ------------------------------------------------------------------ */

export function useMyReports(): MyReport[] {
  const reports = useMock((s) => s.reports);
  return useMemo(() => [...reports].sort((a, b) => b.createdAt - a.createdAt), [reports]);
}

export async function submitReport(input: NewReport): Promise<Report> {
  const { deviceId } = useMock.getState();
  const now = Date.now();
  const report: Report = {
    ...input,
    id: ulid(now),
    deviceId,
    createdHlc: `${now}:0:${deviceId}`,
    channel: 'net',
  };
  useMock.setState((s) => ({
    reports: [...s.reports, { report, progress: 'queued', createdAt: now }],
    outbox: [...s.outbox, report.id],
  }));
  scheduleFlush();
  return report;
}

/* ------------------------------------------------------------------ */
/* Tasks and incidents (volunteer mode)                                 */
/* ------------------------------------------------------------------ */

export function useTasks(): Task[] {
  return useMock((s) => s.tasks);
}

export function useIncidents(): Incident[] {
  return useMock((s) => s.incidents);
}

export async function setTaskState(taskId: string, state: TaskState): Promise<void> {
  const { deviceId } = useMock.getState();
  useMock.setState((s) => ({
    tasks: s.tasks.map((t) =>
      t.id === taskId
        ? { ...t, state, assigneeDeviceId: state === 'taken' ? deviceId : t.assigneeDeviceId }
        : t,
    ),
    outbox: [...s.outbox, ulid()],
  }));
  scheduleFlush();
}

/* ------------------------------------------------------------------ */
/* Device and sync status                                               */
/* ------------------------------------------------------------------ */

export function useDeviceId(): string {
  return useMock((s) => s.deviceId);
}

export function useSyncStatus(): SyncStatus {
  const online = useNet((s) => s.online);
  const syncing = useNet((s) => s.syncing);
  const queued = useMock((s) => s.outbox.length);
  return useMemo(() => ({ online, syncing, queued }), [online, syncing, queued]);
}
