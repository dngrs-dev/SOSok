/**
 * What the HQ dashboard shows, derived from synced data.
 *
 * The server worker is the authority on incidents: they arrive as HQ-signed
 * ops, so every HQ laptop and phone sees the same ids and statuses. When the
 * laptop has no server (offline, or the worker has not run yet), the same
 * verification runs locally, so HQ keeps working from what it has.
 */
import {
  type Incident,
  type Report,
  type Resource,
  type ScoreBreakdown,
  type Task,
  type VerificationResult,
  verificationSignals,
  verifyIncidents,
} from '@sosok/shared';

export interface StaffData {
  reports: readonly Report[];
  resources: readonly Resource[];
  /** Incidents synced from the server worker. */
  incidents: readonly Incident[];
  tasks: readonly Task[];
  now: number;
  /** Breakdowns served by `GET /api/verification`, when reachable. */
  serverBreakdowns?: ReadonlyMap<string, ScoreBreakdown>;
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
  const local = verifyIncidents({
    reports: data.reports,
    resources: data.resources,
    previousIncidents: data.incidents,
    ...signals,
    now: data.now,
  });
  if (!serverCaughtUp(local.incidents, data.incidents)) {
    return { verification: local, local: true };
  }
  const breakdowns = new Map(local.breakdowns);
  for (const [id, breakdown] of data.serverBreakdowns ?? []) breakdowns.set(id, breakdown);
  return {
    verification: {
      incidents: [...data.incidents].sort(ORDER),
      breakdowns,
      limitedReportCount: local.limitedReportCount,
    },
    local: false,
  };
}

export interface Volunteer {
  deviceId: string;
  name: string;
}

/** Volunteers HQ knows: devices that took or were given a task. */
export function knownVolunteers(tasks: readonly Task[], label: string): Volunteer[] {
  const ids = [...new Set(tasks.map((t) => t.assigneeDeviceId).filter((id) => id !== undefined))];
  return ids.sort().map((deviceId) => ({ deviceId, name: `${label} ${shortDeviceId(deviceId)}` }));
}

/** Last 4 characters of a device id: enough to tell volunteers apart. */
export function shortDeviceId(deviceId: string): string {
  return deviceId.slice(-4).toUpperCase();
}
