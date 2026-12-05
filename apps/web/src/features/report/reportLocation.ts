import { locate, useGeo, WARSAW_CENTER } from '@/ui/geolocation';

export interface ReportLocation {
  lat: number;
  lon: number;
  accuracyM?: number;
}

/** Accuracy reported when no position is known at all (whole city). */
export const UNKNOWN_ACCURACY_M = 20_000;
const FRESH_MS = 2 * 60_000;

/**
 * Best position available for an SOS without making the user wait:
 * a fresh fix, else a quick GPS attempt, else the last known one,
 * else the city centre marked with a huge accuracy radius.
 */
export async function bestEffortLocation(): Promise<ReportLocation> {
  const known = useGeo.getState().position;
  if (known && Date.now() - known.at < FRESH_MS) return known;
  const fix = (await locate(6000)) ?? known;
  if (fix) return fix;
  return { ...WARSAW_CENTER, accuracyM: UNKNOWN_ACCURACY_M };
}
