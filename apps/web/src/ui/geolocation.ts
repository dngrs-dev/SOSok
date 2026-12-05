import { create } from 'zustand';
import { setSettings, useSettings, type LastLocation } from './settings';

export type GeoStatus = 'idle' | 'locating' | 'ok' | 'denied' | 'unavailable';

interface GeoState {
  status: GeoStatus;
  position: LastLocation | null;
}

/** Warsaw city centre, used when no position is known yet. */
export const WARSAW_CENTER = { lat: 52.2297, lon: 21.0122 } as const;

export const useGeo = create<GeoState>(() => ({
  status: 'idle',
  position: useSettings.getState().lastLocation,
}));

let pending: Promise<LastLocation | null> | null = null;

/**
 * One-shot position request (PLAN.md F3: geolocation on demand, never continuous).
 * Concurrent callers share the same request.
 */
export function locate(timeoutMs = 10_000): Promise<LastLocation | null> {
  if (pending) return pending;
  if (!('geolocation' in navigator)) {
    useGeo.setState({ status: 'unavailable' });
    return Promise.resolve(useGeo.getState().position);
  }
  useGeo.setState({ status: 'locating' });
  pending = new Promise<LastLocation | null>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const loc: LastLocation = {
          lat: p.coords.latitude,
          lon: p.coords.longitude,
          accuracyM: Math.round(p.coords.accuracy),
          at: Date.now(),
        };
        useGeo.setState({ status: 'ok', position: loc });
        setSettings({ lastLocation: loc });
        resolve(loc);
      },
      (err) => {
        useGeo.setState({ status: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable' });
        resolve(useGeo.getState().position);
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    );
  }).finally(() => {
    pending = null;
  });
  return pending;
}

/** True when the browser already has location permission (no prompt needed). */
export async function hasLocationPermission(): Promise<boolean> {
  try {
    const p = await navigator.permissions?.query({ name: 'geolocation' });
    return p?.state === 'granted';
  } catch {
    return false;
  }
}
