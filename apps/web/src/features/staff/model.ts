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
  type GeoPoint,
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

export interface Volunteer {
  deviceId: string;
  name: string;
}

/** Display the assignment roster by short device ID. */
export function knownVolunteers(deviceIds: readonly string[], label: string): Volunteer[] {
  return [...new Set(deviceIds)].sort().map((deviceId) => ({
    deviceId,
    name: volunteerName(deviceId, label),
  }));
}

export function volunteerName(deviceId: string, label: string): string {
  return `${label} ${shortDeviceId(deviceId)}`;
}

/** Last 4 characters of a device id: enough to tell volunteers apart. */
export function shortDeviceId(deviceId: string): string {
  return deviceId.slice(-4).toUpperCase();
}
