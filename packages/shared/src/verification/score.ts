import type { IncidentStatus, ReportCategory, Resource } from '../types.js';
import { distanceMeters, type GeoPoint, type IncidentCluster } from './cluster.js';

export type IncidentReview = Extract<IncidentStatus, 'confirmed' | 'false_alarm' | 'resolved'>;

export interface DeviceHistory {
  confirmed: number;
  reviewed: number;
}

export interface IncidentVote {
  deviceId: string;
  kind: 'outdated' | 'false_alarm';
}

export interface ScoreOptions {
  now: number;
  histories?: ReadonlyMap<string, DeviceHistory>;
  authorLocations?: ReadonlyMap<string, GeoPoint>;
  votes?: readonly IncidentVote[];
  spammedDevices?: ReadonlySet<string>;
  volunteerConfirmed?: boolean;
  review?: IncidentReview;
  /**
   * The incident was already confirmed in the previous run. Time then no
   * longer lowers its credibility: the event happened. Only new evidence
   * (votes, spam) or a staff decision can demote it.
   */
  wasConfirmed?: boolean;
}

export interface ScoreBreakdown {
  independentDevices: number;
  devices: number;
  reputation: number;
  proximity: number;
  photo: number;
  votes: number;
  spam: number;
  timeMultiplier: number;
  review?: IncidentReview | 'volunteer';
}

const MINUTE = 60_000;

const HALF_LIFE_MINUTES: Record<ReportCategory, number> = {
  sos_medical: 30,
  sos_trapped: 30,
  fire: 45,
  flood: 180,
  blocked_road: 360,
  no_water: 360,
  need_water: 120,
  need_meds: 120,
  no_power: 360,
  building_damage: 360,
  resource_status: 360,
  other: 120,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function deviceEvidence(count: number): number {
  if (count < 4) return [0, 0.35, 0.6, 0.8][count] ?? 0;
  return 0.8 + 0.1 * (1 - 0.5 ** (count - 3));
}

export function statusForCredibility(credibility: number): IncidentStatus {
  if (credibility < 0.3) return 'unverified';
  return credibility <= 0.7 ? 'probable' : 'confirmed';
}

export function scoreIncident(
  cluster: IncidentCluster,
  options: ScoreOptions,
): {
  credibility: number;
  status: IncidentStatus;
  breakdown: ScoreBreakdown;
  /** Credibility with time decay, for priority: old events sink in HQ's queue. */
  urgency: number;
} {
  const devices = new Set<string>();
  const proximityByDevice = new Map<string, number>();
  let reputation = 0;
  let spam = 0;

  for (const report of cluster.reports) {
    const author = options.authorLocations?.get(report.id);
    if (author) {
      const isSos = report.category === 'sos_medical' || report.category === 'sos_trapped';
      if (!isSos)
        proximityByDevice.set(
          report.deviceId,
          clamp((distanceMeters(author, report) - 150) / 850, 0, 1),
        );
    }
    if (devices.has(report.deviceId)) continue;
    devices.add(report.deviceId);

    const history = options.histories?.get(report.deviceId);
    if (history && history.reviewed > 0) {
      const confirmed = clamp(history.confirmed, 0, history.reviewed);
      const share = (confirmed + 2) / (history.reviewed + 4);
      reputation += (share - 0.5) * 0.28;
    }
    if (options.spammedDevices?.has(report.deviceId)) spam -= 0.25;
  }

  const votes = new Map<string, number>();
  for (const vote of options.votes ?? []) {
    const penalty = vote.kind === 'false_alarm' ? 0.16 : 0.08;
    votes.set(vote.deviceId, Math.max(penalty, votes.get(vote.deviceId) ?? 0));
  }
  const negativeEvidence = [...votes.values()].reduce((sum, penalty) => sum + penalty, 0);
  const count = Math.max(1, devices.size);
  const proximity = [...proximityByDevice.values()].reduce((sum, penalty) => sum + penalty, 0);
  const age = Math.max(0, options.now - cluster.lastSeen);

  const breakdown: ScoreBreakdown = {
    independentDevices: devices.size,
    devices: deviceEvidence(devices.size),
    reputation: reputation / count,
    proximity: (-0.18 * proximity) / count,
    photo: cluster.reports.some((report) => report.photoThumb) ? 0.1 : 0,
    votes: -Math.min(0.48, negativeEvidence),
    spam: spam / count,
    timeMultiplier: 0.5 ** (age / (HALF_LIFE_MINUTES[cluster.category] * MINUTE)),
    review: options.review ?? (options.volunteerConfirmed ? 'volunteer' : undefined),
  };

  const evidence =
    breakdown.devices +
    breakdown.reputation +
    breakdown.proximity +
    breakdown.photo +
    breakdown.votes +
    breakdown.spam;
  const decayed = clamp(evidence * breakdown.timeMultiplier, 0, 1);
  const automatic = options.wasConfirmed ? clamp(evidence, 0, 1) : decayed;
  const confirmed = options.review === 'confirmed' || options.volunteerConfirmed;
  const credibility = options.review === 'false_alarm' ? 0 : confirmed ? 1 : automatic;
  const urgency = options.review === 'false_alarm' ? 0 : confirmed ? 1 : decayed;
  return {
    credibility,
    status: options.review ?? statusForCredibility(credibility),
    breakdown,
    urgency,
  };
}

export function incidentPriority(
  cluster: IncidentCluster,
  credibility: number,
  nearbyResources: readonly Resource[],
): number {
  const severity = Math.max(...cluster.reports.map((report) => report.severity));
  let exposure = 0;
  for (const resource of nearbyResources) {
    if (
      (resource.type === 'hospital' || resource.type === 'shelter') &&
      resource.status !== 'closed' &&
      distanceMeters(cluster, resource) <= 600
    ) {
      exposure += Math.max(0, resource.occupancy ?? 1);
    }
  }
  return severity * credibility * Math.max(1, exposure);
}
