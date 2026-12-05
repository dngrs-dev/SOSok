import { distance } from '@turf/distance';
import type { Report, ReportCategory } from '../types.js';

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface IncidentCluster extends GeoPoint {
  id: string;
  category: ReportCategory;
  reports: Report[];
  firstSeen: number;
  lastSeen: number;
}

const MINUTE = 60_000;
const INFRASTRUCTURE = new Set<ReportCategory>([
  'blocked_road',
  'no_water',
  'no_power',
  'building_damage',
  'resource_status',
]);

export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  return distance([a.lon, a.lat], [b.lon, b.lat], { units: 'meters' });
}

export function reportTime(report: Report): number {
  const wallTime = report.createdHlc.split(':', 1)[0];
  return wallTime && /^\d+$/.test(wallTime) ? Number(wallTime) : NaN;
}

export function orderedReports(reports: readonly Report[]): Report[] {
  const seen = new Set<string>();
  return reports
    .filter(
      (report) =>
        Number.isSafeInteger(reportTime(report)) &&
        Number.isFinite(report.lat) &&
        Math.abs(report.lat) <= 90 &&
        Number.isFinite(report.lon) &&
        Math.abs(report.lon) <= 180,
    )
    .sort((a, b) => reportTime(a) - reportTime(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .filter((report) => {
      if (seen.has(report.id)) return false;
      seen.add(report.id);
      return true;
    });
}

function normalizedText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, ' ')
    .trim();
}

function trigrams(text: string): Set<string> {
  const grams = new Set<string>();
  for (let index = 0; index + 3 <= text.length; index += 1) {
    grams.add(text.slice(index, index + 3));
  }
  return grams;
}

function compatibleText(a: Report, b: Report): boolean {
  if (a.category !== 'other' || !a.text || !b.text) return true;
  const left = normalizedText(a.text);
  const right = normalizedText(b.text);
  if (left === right) return true;
  const leftGrams = trigrams(left);
  const rightGrams = trigrams(right);
  let shared = 0;
  for (const gram of leftGrams) {
    if (rightGrams.has(gram)) shared += 1;
  }
  return (
    leftGrams.size + rightGrams.size > 0 && (2 * shared) / (leftGrams.size + rightGrams.size) >= 0.6
  );
}

function centroid(reports: readonly Report[]): GeoPoint {
  const origin = reports[0]?.lon ?? 0;
  let lat = 0;
  let lonOffset = 0;
  for (const report of reports) {
    lat += report.lat;
    lonOffset += ((report.lon - origin + 540) % 360) - 180;
  }
  return {
    lat: lat / reports.length,
    lon: ((origin + lonOffset / reports.length + 540) % 360) - 180,
  };
}

export function clusterReports(reports: readonly Report[]): IncidentCluster[] {
  const byCategory = new Map<ReportCategory, IncidentCluster[]>();
  const clusters: IncidentCluster[] = [];

  for (const report of orderedReports(reports)) {
    const time = reportTime(report);
    const radius = report.category === 'flood' ? 400 : 150;
    const window = (INFRASTRUCTURE.has(report.category) ? 180 : 30) * MINUTE;
    const candidates = byCategory.get(report.category) ?? [];
    const individual = report.category === 'need_water' || report.category === 'need_meds';
    const cluster = candidates.find(
      (candidate) =>
        (!individual || candidate.reports[0]?.deviceId === report.deviceId) &&
        time - candidate.firstSeen <= window &&
        candidate.reports.every(
          (member) =>
            (report.category !== 'resource_status' || report.resourceId === member.resourceId) &&
            distanceMeters(report, member) <= radius &&
            compatibleText(report, member),
        ),
    );

    if (cluster) {
      cluster.reports.push(report);
      cluster.lastSeen = time;
      continue;
    }

    const created: IncidentCluster = {
      id: 'incident:' + report.id,
      category: report.category,
      reports: [report],
      lat: report.lat,
      lon: report.lon,
      firstSeen: time,
      lastSeen: time,
    };
    candidates.push(created);
    byCategory.set(report.category, candidates);
    clusters.push(created);
  }

  return clusters.map((cluster) => ({ ...cluster, ...centroid(cluster.reports) }));
}
