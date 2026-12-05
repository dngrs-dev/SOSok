import type { Incident, Report, ReportCategory, Task } from '@sosok/shared';

/** What a person sees about a problem: plain credibility, never who reported it. */
export type ProblemState = 'unverified' | 'probable' | 'confirmed' | 'resolved';

export interface ProblemPoint {
  /** Incident id, or `report:<id>` for a report not clustered yet. */
  id: string;
  incidentId?: string;
  category: ReportCategory;
  lat: number;
  lon: number;
  state: ProblemState;
  /** How many reports describe it. */
  reports: number;
  lastSeen: number;
  sos: boolean;
  /** A volunteer took a task for it. */
  helpOnTheWay: boolean;
}

const SOS = new Set<ReportCategory>(['sos_medical', 'sos_trapped']);

function reportTime(report: Report): number {
  const wall = Number(report.createdHlc.split(':', 1)[0]);
  return Number.isFinite(wall) ? wall : 0;
}

/**
 * Problems on the public map (user requirement, PLAN.md F6 statuses):
 * incidents from the synced data plus reports no incident covers yet (e.g. my
 * own queued report, or reports received by QR) as single unconfirmed points.
 * False alarms and incidents emptied by re-clustering are hidden; resource
 * status reports are shown on the resources themselves.
 */
export function problemPoints(
  incidents: readonly Incident[],
  reports: readonly Report[],
  tasks: readonly Task[] = [],
): ProblemPoint[] {
  const covered = new Set<string>();
  const points: ProblemPoint[] = [];
  const helped = new Set(
    tasks.filter((t) => t.state === 'taken' && t.incidentId).map((t) => t.incidentId!),
  );
  for (const incident of incidents) {
    for (const id of incident.reportIds) covered.add(id);
    if (incident.reportIds.length === 0 || incident.status === 'false_alarm') continue;
    if (incident.category === 'resource_status') continue;
    points.push({
      id: incident.id,
      incidentId: incident.id,
      category: incident.category,
      lat: incident.lat,
      lon: incident.lon,
      state: incident.status,
      reports: incident.reportIds.length,
      lastSeen: incident.lastSeen,
      sos: SOS.has(incident.category),
      helpOnTheWay: helped.has(incident.id),
    });
  }
  for (const report of reports) {
    if (covered.has(report.id) || report.category === 'resource_status') continue;
    points.push({
      id: `report:${report.id}`,
      category: report.category,
      lat: report.lat,
      lon: report.lon,
      state: 'unverified',
      reports: 1,
      lastSeen: reportTime(report),
      sos: SOS.has(report.category),
      helpOnTheWay: false,
    });
  }
  return points;
}
