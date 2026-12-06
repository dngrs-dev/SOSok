/**
 * What the HQ dashboard shows, derived from synced data.
 *
 * The server worker is the authority on incidents: they arrive as HQ-signed
 * ops, so every HQ laptop and phone sees the same ids and statuses. When the
 * laptop has no server (offline, or the worker has not run yet), the same
 * verification runs locally, so HQ keeps working from what it has.
 */
import {
  type DeviceHistory,
  distanceMeters,
  type IncidentStatus,
  reportProgress,
  type GeoPoint,
  type Incident,
  type Report,
  type Resource,
  type ResourceType,
  type ScoreBreakdown,
  type Task,
  type VerificationResult,
  verificationSignals,
  verifyIncidents,
  type VolunteerEntry,
} from '@sosok/shared';
import { statusConfidence } from '@/features/map/ageing';

export interface StaffData {
  reports: readonly Report[];
  resources: readonly Resource[];
  /** Incidents synced from the server worker. */
  incidents: readonly Incident[];
  tasks: readonly Task[];
  now: number;
  /** Breakdowns served by `GET /api/verification`, when reachable. */
  serverBreakdowns?: ReadonlyMap<string, ScoreBreakdown>;
  /** Demo scenario signals from the server, kept for the offline fallback. */
  demoSignals?: DemoSignals;
}

export interface DemoSignals {
  histories: [string, DeviceHistory][];
  authorLocations: [string, GeoPoint][];
}

export interface StaffView {
  verification: VerificationResult;
  /** Incidents come from this device's own run, not the server. */
  local: boolean;
}

const ORDER = (a: Incident, b: Incident) =>
  b.priority - a.priority || b.lastSeen - a.lastSeen || a.id.localeCompare(b.id);

/**
 * True when every report the verification clusters is in a synced incident.
 * Reports it leaves out (rate-limited, SMS copies of synced reports) never
 * appear in any incident, so they do not count.
 */
export function serverCaughtUp(
  clustered: readonly Incident[],
  synced: readonly Incident[],
): boolean {
  const covered = new Set(synced.flatMap((i) => i.reportIds));
  return clustered.every((incident) => incident.reportIds.every((id) => covered.has(id)));
}

export function staffView(data: StaffData): StaffView {
  const signals = verificationSignals(data);
  const demo = data.demoSignals ?? { histories: [], authorLocations: [] };
  // Same inputs as the server worker: demo history first, real reviews win.
  const local = verifyIncidents({
    reports: data.reports,
    resources: data.resources,
    previousIncidents: data.incidents,
    ...signals,
    histories: new Map([...demo.histories, ...signals.histories]),
    authorLocations: new Map([...demo.authorLocations, ...signals.authorLocations]),
    now: data.now,
  });
  // Incidents the worker emptied (reports merged elsewhere) are not shown.
  const synced = data.incidents.filter((i) => i.reportIds.length > 0);
  if (!serverCaughtUp(local.incidents, synced)) {
    return { verification: local, local: true };
  }
  // Server incidents are explained only by the server's own breakdowns, so a
  // score and its explanation always come from the same run.
  const breakdowns = new Map(data.serverBreakdowns ?? []);
  return {
    verification: {
      incidents: [...synced].sort(ORDER),
      breakdowns,
      limitedReportCount: local.limitedReportCount,
    },
    local: false,
  };
}

export interface PointTally {
  /** Works (also with a queue), confirmed recently. */
  working: number;
  /** Empty or closed, confirmed recently. */
  down: number;
  /** Nobody checked, or the last check is too old to rely on. */
  unknown: number;
}

/**
 * Points of one type by what HQ can rely on now. An old confirmation counts
 * as unknown, the same way the phones grey it out (PLAN.md F2).
 */
export function tallyPoints(
  resources: readonly Resource[],
  type: ResourceType,
  now: number,
): PointTally {
  const tally: PointTally = { working: 0, down: 0, unknown: 0 };
  for (const resource of resources) {
    if (resource.type !== type) continue;
    if (statusConfidence(resource, now).uncertain) tally.unknown += 1;
    else if (resource.status === 'ok' || resource.status === 'queue') tally.working += 1;
    else tally.down += 1;
  }
  return tally;
}

export interface Volunteer {
  deviceId: string;
  /** The volunteer's own name, or "Volunteer Q94N"; the short id is added on a clash. */
  name: string;
  lat?: number;
  lon?: number;
}

/**
 * The roster as HQ shows it: one entry per phone, by name. Phones without a
 * name get "Volunteer Q94N"; two phones with the same name get the short id
 * after it, so staff can tell them apart.
 */
export function knownVolunteers(entries: readonly VolunteerEntry[], label: string): Volunteer[] {
  const byDevice = new Map(entries.map((entry) => [entry.deviceId, entry]));
  const named = [...byDevice.values()].map((entry) => ({
    entry,
    name: entry.name ?? volunteerName(entry.deviceId, label),
  }));
  const counts = new Map<string, number>();
  for (const { name } of named) counts.set(name, (counts.get(name) ?? 0) + 1);
  return named
    .map(({ entry, name }) => ({
      deviceId: entry.deviceId,
      name: counts.get(name)! > 1 ? `${name} · ${shortDeviceId(entry.deviceId)}` : name,
      ...(entry.lat !== undefined && entry.lon !== undefined
        ? { lat: entry.lat, lon: entry.lon }
        : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId));
}

export interface RankedVolunteer extends Volunteer {
  /** Metres to the incident; undefined when the phone shares no location. */
  distanceM?: number;
}

/** Volunteers nearest to the incident first; those without a location last. */
export function rankVolunteers(
  volunteers: readonly Volunteer[],
  incident: GeoPoint,
): RankedVolunteer[] {
  const ranked: RankedVolunteer[] = volunteers.map((volunteer) =>
    volunteer.lat !== undefined && volunteer.lon !== undefined
      ? {
          ...volunteer,
          distanceM: distanceMeters({ lat: volunteer.lat, lon: volunteer.lon }, incident),
        }
      : { ...volunteer },
  );
  const far = Number.POSITIVE_INFINITY;
  return ranked.sort(
    (a, b) => (a.distanceM ?? far) - (b.distanceM ?? far) || a.name.localeCompare(b.name),
  );
}

export function volunteerName(deviceId: string, label: string): string {
  return `${label} ${shortDeviceId(deviceId)}`;
}

/** Last 4 characters of a device id: enough to tell volunteers apart. */
export function shortDeviceId(deviceId: string): string {
  return deviceId.slice(-4).toUpperCase();
}

// ---------------------------------------------------------------------------
// What the dashboard shows for each incident (plain words, no raw scores).
// ---------------------------------------------------------------------------

/** Status shown to staff: the incident status, or "help on the way". */
export type DisplayStatus = IncidentStatus | 'in_progress';

export function displayStatus(incident: Incident, tasks: readonly Task[] = []): DisplayStatus {
  if (incident.status === 'false_alarm') return incident.status;
  const progress = reportProgress({ queued: false, incident, tasks });
  return progress === 'in_progress' || progress === 'resolved' ? progress : incident.status;
}

export function isSos(incident: Pick<Incident, 'category'>): boolean {
  return incident.category === 'sos_medical' || incident.category === 'sos_trapped';
}

export type QueueGroup = 'sos' | 'review' | 'confirmed' | 'help' | 'closed';
export const QUEUE_GROUPS: readonly QueueGroup[] = ['sos', 'review', 'confirmed', 'help', 'closed'];

/** Where an incident sits in the queue: open SOS always first, closed last. */
export function queueGroup(incident: Incident, status: DisplayStatus): QueueGroup {
  if (status === 'resolved' || status === 'false_alarm') return 'closed';
  if (isSos(incident)) return 'sos';
  if (status === 'in_progress') return 'help';
  if (status === 'confirmed') return 'confirmed';
  return 'review';
}

/** "open" (the default) is everything not finished yet: closed cases stay out of the way. */
export type QueueFilter = 'open' | 'sos' | 'review' | 'help' | 'closed' | 'all';

/** Whether an incident matches a counter used as a queue filter. */
export function matchesFilter(group: QueueGroup, filter: QueueFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'open') return group !== 'closed';
  if (filter === 'review') return group === 'review' || group === 'confirmed';
  return group === filter;
}

export function groupQueue(
  incidents: readonly Incident[],
  statusOf: (incident: Incident) => DisplayStatus,
): { group: QueueGroup; incidents: Incident[] }[] {
  const groups = new Map<QueueGroup, Incident[]>(QUEUE_GROUPS.map((g) => [g, []]));
  for (const incident of incidents)
    groups.get(queueGroup(incident, statusOf(incident)))!.push(incident);
  // SOS that still need a decision come before SOS already being handled.
  const waiting = (incident: Incident) => (statusOf(incident) === 'in_progress' ? 1 : 0);
  groups.get('sos')!.sort((a, b) => waiting(a) - waiting(b));
  return QUEUE_GROUPS.map((group) => ({ group, incidents: groups.get(group)! })).filter(
    (g) => g.incidents.length > 0,
  );
}

export interface QueueCounts {
  /** Everything not closed. */
  open: number;
  sos: number;
  review: number;
  help: number;
  closed: number;
}

export function queueCounts(
  incidents: readonly Incident[],
  statusOf: (incident: Incident) => DisplayStatus,
): QueueCounts {
  const counts: QueueCounts = { open: 0, sos: 0, review: 0, help: 0, closed: 0 };
  for (const incident of incidents) {
    const group = queueGroup(incident, statusOf(incident));
    if (group !== 'closed') counts.open += 1;
    if (group === 'confirmed') counts.review += 1;
    else counts[group] += 1;
  }
  return counts;
}

/** Credibility in words; "suspicious" when the evidence speaks against it. */
export type CredibilityLevel = 'high' | 'medium' | 'low' | 'suspicious';

export function credibilityLevel(
  credibility: number,
  breakdown?: ScoreBreakdown,
): CredibilityLevel {
  if (credibility > 0.7) return 'high';
  if (credibility >= 0.3) return 'medium';
  const against =
    breakdown &&
    (breakdown.reputation < -0.05 || breakdown.proximity < -0.05 || breakdown.spam < 0);
  return against ? 'suspicious' : 'low';
}

export interface Reason {
  /** i18n key under `staff.why`. */
  key: string;
  good: boolean;
  count?: number;
}

/** The score breakdown as 2–5 plain sentences, strongest first. */
export function explainScore(breakdown: ScoreBreakdown | undefined): Reason[] {
  if (!breakdown) return [];
  const reasons: Reason[] = [];
  if (breakdown.review === 'volunteer') reasons.push({ key: 'volunteer', good: true });
  if (breakdown.independentDevices > 1) {
    reasons.push({ key: 'devices', good: true, count: breakdown.independentDevices });
  } else {
    reasons.push({ key: 'oneDevice', good: false });
  }
  if (breakdown.reputation > 0.02) reasons.push({ key: 'goodHistory', good: true });
  if (breakdown.reputation < -0.02) reasons.push({ key: 'badHistory', good: false });
  if (breakdown.proximity < -0.02) reasons.push({ key: 'far', good: false });
  else if (breakdown.independentDevices > 0) reasons.push({ key: 'near', good: true });
  if (breakdown.photo > 0) reasons.push({ key: 'photo', good: true });
  if (breakdown.votes < 0) reasons.push({ key: 'votes', good: false });
  if (breakdown.spam < 0) reasons.push({ key: 'spam', good: false });
  if (breakdown.timeMultiplier < 0.6) reasons.push({ key: 'old', good: false });
  return reasons;
}

/** The one thing staff should do next with an incident. */
export type NextStep = 'decide' | 'dispatch' | 'follow' | 'close' | 'closed';

export function nextStep(incident: Incident, tasks: readonly Task[]): NextStep {
  if (incident.status === 'resolved' || incident.status === 'false_alarm') return 'closed';
  const active = tasks.filter((task) => task.state !== 'cancelled');
  if (active.length > 0 && active.every((task) => task.state === 'done')) return 'close';
  if (active.length > 0) return 'follow';
  return incident.status === 'confirmed' ? 'dispatch' : 'decide';
}

/** Distinct phones behind an incident's reports. */
export function deviceCount(incident: Incident, reports: ReadonlyMap<string, Report>): number {
  return new Set(incident.reportIds.map((id) => reports.get(id)?.deviceId ?? id)).size;
}
