import { dropSmsCopies } from '../codec.js';
import type { Incident, Report, Resource } from '../types.js';
import { clusterReports, type GeoPoint, type IncidentCluster } from './cluster.js';
import { limitReports } from './rateLimit.js';
import {
  incidentPriority,
  scoreIncident,
  type DeviceHistory,
  type IncidentReview,
  type IncidentVote,
  type ScoreBreakdown,
} from './score.js';

export interface VerificationInput {
  reports: readonly Report[];
  resources?: readonly Resource[];
  previousIncidents?: readonly Incident[];
  reviews?: ReadonlyMap<string, IncidentReview>;
  volunteerConfirmations?: ReadonlySet<string>;
  votes?: ReadonlyMap<string, readonly IncidentVote[]>;
  histories?: ReadonlyMap<string, DeviceHistory>;
  authorLocations?: ReadonlyMap<string, GeoPoint>;
  now: number;
}

export interface VerificationResult {
  incidents: Incident[];
  breakdowns: ReadonlyMap<string, ScoreBreakdown>;
  limitedReportCount: number;
}

function incidentIds(
  clusters: readonly IncidentCluster[],
  previous: readonly Incident[],
): string[] {
  const previousByReport = new Map<string, string>();
  for (const incident of [...previous].sort((a, b) => a.id.localeCompare(b.id))) {
    for (const reportId of incident.reportIds) previousByReport.set(reportId, incident.id);
  }

  const matches: { index: number; oldId: string; overlap: number }[] = [];
  for (const [index, cluster] of clusters.entries()) {
    const counts = new Map<string, number>();
    for (const report of cluster.reports) {
      const id = previousByReport.get(report.id);
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    for (const [oldId, overlap] of counts) matches.push({ index, oldId, overlap });
  }
  matches.sort(
    (a, b) => b.overlap - a.overlap || a.index - b.index || a.oldId.localeCompare(b.oldId),
  );

  const assigned = new Map<number, string>();
  const used = new Set<string>();
  for (const { index, oldId } of matches) {
    if (used.has(oldId) || assigned.has(index)) continue;
    assigned.set(index, oldId);
    used.add(oldId);
  }
  return clusters.map((cluster, index) => {
    const preserved = assigned.get(index);
    if (preserved) return preserved;
    let id = cluster.id;
    while (used.has(id)) id += ':new';
    used.add(id);
    return id;
  });
}

export function verifyIncidents(input: VerificationInput): VerificationResult {
  // An SMS report and the same report synced later are one witness, not two.
  const { accepted, limited, spammedDevices } = limitReports(dropSmsCopies(input.reports));
  const clusters = clusterReports(accepted);
  const ids = incidentIds(clusters, input.previousIncidents ?? []);
  const previousStatus = new Map((input.previousIncidents ?? []).map((i) => [i.id, i.status]));
  const breakdowns = new Map<string, ScoreBreakdown>();

  const incidents = clusters.map((cluster, index): Incident => {
    const id = ids[index] ?? cluster.id;
    const { credibility, status, breakdown, urgency } = scoreIncident(cluster, {
      now: input.now,
      histories: input.histories,
      authorLocations: input.authorLocations,
      votes: input.votes?.get(id),
      spammedDevices,
      volunteerConfirmed: input.volunteerConfirmations?.has(id),
      review: input.reviews?.get(id),
      wasConfirmed: previousStatus.get(id) === 'confirmed',
    });
    breakdowns.set(id, breakdown);

    return {
      id,
      category: cluster.category,
      reportIds: cluster.reports.map((report) => report.id),
      lat: cluster.lat,
      lon: cluster.lon,
      credibility,
      status,
      priority:
        status === 'false_alarm' || status === 'resolved'
          ? 0
          : incidentPriority(cluster, urgency, input.resources ?? []),
      firstSeen: cluster.firstSeen,
      lastSeen: cluster.lastSeen,
    };
  });

  incidents.sort(
    (a, b) => b.priority - a.priority || b.lastSeen - a.lastSeen || a.id.localeCompare(b.id),
  );
  return { incidents, breakdowns, limitedReportCount: limited.length };
}

export * from './cluster.js';
export * from './rateLimit.js';
export * from './scenario.js';
export * from './floodScenario.js';
export * from './score.js';
export * from './signals.js';
