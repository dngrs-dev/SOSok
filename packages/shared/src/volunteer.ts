/**
 * Volunteer presence details shown to HQ (PLAN.md F8): an optional name and
 * an approximate location, so staff can send the nearest volunteer.
 */
import { distanceMeters } from './verification/cluster.js';

/** Longest volunteer name HQ shows. */
export const VOLUNTEER_NAME_MAX = 40;

/** A new location is sent after moving this far... */
export const VOLUNTEER_MOVE_M = 200;
/** ...or after this long, whichever comes first. */
export const VOLUNTEER_LOCATION_MAX_AGE_MS = 5 * 60_000;

/**
 * Name as HQ will show it: trimmed, single spaces, no control characters,
 * at most 40 characters. `undefined` when nothing is left.
 */
export function cleanVolunteerName(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const text = raw
    .replace(/\p{Cc}/gu, ' ') // control characters
    .replace(/\s+/g, ' ')
    .trim();
  const name = Array.from(text).slice(0, VOLUNTEER_NAME_MAX).join('').trim();
  return name || undefined;
}

/** Rounds a coordinate to 3 decimals, about 100 m: enough to rank by distance. */
export function roundVolunteerCoord(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Whether a volunteer's phone should send its (rounded) location again. */
export function shouldSendVolunteerLocation(
  previous: { lat: number; lon: number; at: number } | undefined,
  next: { lat: number; lon: number },
  now: number,
): boolean {
  if (!previous) return true;
  if (now - previous.at >= VOLUNTEER_LOCATION_MAX_AGE_MS) return true;
  return distanceMeters(previous, next) >= VOLUNTEER_MOVE_M;
}
