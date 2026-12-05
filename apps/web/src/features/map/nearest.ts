import bearing from '@turf/bearing';
import distance from '@turf/distance';
import type { Resource, ResourceType } from '@/mocks/types';

export interface LatLon {
  lat: number;
  lon: number;
}

export interface NearestResult {
  resource: Resource;
  distanceM: number;
  /** Compass bearing from the origin, 0..360 (0 = north). */
  bearingDeg: number;
}

/** A point is a candidate unless it is known to be empty or closed. */
export function isPossiblyWorking(r: Pick<Resource, 'status'>): boolean {
  return r.status !== 'empty' && r.status !== 'closed';
}

export function distanceMeters(a: LatLon, b: LatLon): number {
  return distance([a.lon, a.lat], [b.lon, b.lat], { units: 'meters' });
}

export function bearingDegrees(from: LatLon, to: LatLon): number {
  return (bearing([from.lon, from.lat], [to.lon, to.lat]) + 360) % 360;
}

/**
 * The N nearest possibly-working points of the given types (fully offline).
 * Ties in distance are broken by status: confirmed "ok" first.
 */
export function nearestResources(
  resources: readonly Resource[],
  origin: LatLon,
  types: readonly ResourceType[],
  limit = 3,
): NearestResult[] {
  const wanted = new Set(types);
  const rank: Record<Resource['status'], number> = {
    ok: 0,
    queue: 1,
    unknown: 2,
    empty: 3,
    closed: 4,
  };
  return resources
    .filter((r) => wanted.has(r.type) && isPossiblyWorking(r))
    .map((r) => ({ resource: r, distanceM: distanceMeters(origin, r) }))
    .sort((a, b) => a.distanceM - b.distanceM || rank[a.resource.status] - rank[b.resource.status])
    .slice(0, limit)
    .map((x) => ({ ...x, bearingDeg: bearingDegrees(origin, x.resource) }));
}

export type Compass = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
const COMPASS: Compass[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

export function compassPoint(bearingDeg: number): Compass {
  const normalized = ((bearingDeg % 360) + 360) % 360;
  return COMPASS[Math.round(normalized / 45) % 8]!;
}

/** Rounded distance for display: "80 m", "240 m", "1.2 km". */
export function formatDistance(meters: number, locale: string): string {
  if (meters < 1000) {
    const step = meters < 100 ? 10 : 50;
    return `${Math.max(step, Math.round(meters / step) * step)} m`;
  }
  const km = new Intl.NumberFormat(locale, { maximumFractionDigits: meters < 10_000 ? 1 : 0 });
  return `${km.format(meters / 1000)} km`;
}
