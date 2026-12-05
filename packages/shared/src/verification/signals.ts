/**
 * Verification signals derived from synced data. The server worker and the
 * HQ dashboard both feed `verifyIncidents` with them, so they agree on scores.
 */
import type { Incident, Report, Task } from '../types.js';
import { incidentVotes } from '../votes.js';
import type { GeoPoint } from './cluster.js';
import type { DeviceHistory, IncidentReview, IncidentVote } from './score.js';

export interface VerificationSignals {
  /** incidentId → staff decision (`manualStatus`), which overrides scoring. */
  reviews: Map<string, IncidentReview>;
  /** incidentIds a volunteer handled on site (a task for it is done). */
  volunteerConfirmations: Set<string>;
  /** deviceId → how many of its reports staff reviewed and confirmed. */
  histories: Map<string, DeviceHistory>;
  /** incidentId → "outdated" / "false alarm" votes from people on site. */
  votes: Map<string, IncidentVote[]>;
  /** reportId → where the author stood, when they marked the event elsewhere. */
  authorLocations: Map<string, GeoPoint>;
}

const REVIEWS = new Set<string>(['confirmed', 'false_alarm', 'resolved']);

export function isIncidentReview(value: unknown): value is IncidentReview {
  return typeof value === 'string' && REVIEWS.has(value);
}

export function verificationSignals(input: {
  reports: readonly Report[];
  incidents: readonly Incident[];
  tasks: readonly Task[];
}): VerificationSignals {
  const reviews = new Map<string, IncidentReview>();
  for (const incident of input.incidents) {
    if (isIncidentReview(incident.manualStatus)) reviews.set(incident.id, incident.manualStatus);
  }

  const volunteerConfirmations = new Set<string>();
  for (const task of input.tasks) {
    if (task.incidentId && task.state === 'done') volunteerConfirmations.add(task.incidentId);
  }

  // Reputation: of a device's reports that staff reviewed (confirmed or false
  // alarm), how many were confirmed. "Resolved" says nothing about the author.
  const authorOf = new Map(input.reports.map((r) => [r.id, r.deviceId]));
  const histories = new Map<string, DeviceHistory>();
  for (const incident of input.incidents) {
    const review = reviews.get(incident.id);
    if (review !== 'confirmed' && review !== 'false_alarm') continue;
    for (const reportId of incident.reportIds) {
      const deviceId = authorOf.get(reportId);
      if (!deviceId) continue;
      const history = histories.get(deviceId) ?? { confirmed: 0, reviewed: 0 };
      history.reviewed += 1;
      if (review === 'confirmed') history.confirmed += 1;
      histories.set(deviceId, history);
    }
  }

  const votes = new Map<string, IncidentVote[]>();
  for (const incident of input.incidents) {
    const list = incidentVotes(incident.votes);
    if (list.length > 0) votes.set(incident.id, list);
  }

  const authorLocations = new Map<string, GeoPoint>();
  for (const report of input.reports) {
    if (report.authorLat !== undefined && report.authorLon !== undefined) {
      authorLocations.set(report.id, { lat: report.authorLat, lon: report.authorLon });
    }
  }

  return { reviews, volunteerConfirmations, histories, votes, authorLocations };
}
