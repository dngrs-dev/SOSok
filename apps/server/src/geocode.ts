/**
 * `GET /api/geocode?q=Czerniakowska 100`: house-level address search for
 * phones that are online. The phones ship every Warsaw street offline
 * (`places.json`); only house numbers come from here.
 *
 * The server asks Photon (the OpenStreetMap geocoder by komoot) on the
 * phone's behalf, so the third party never sees people's IP addresses. Calls
 * are spaced out (fair use) and answers are cached in memory.
 */
import type { FastifyInstance } from 'fastify';

/** Warsaw, as in the basemap: west, south, east, north. */
const BBOX = '20.85,52.09,21.28,52.37';
const DEFAULT_URL = 'https://photon.komoot.io/api/';
const CACHE_SIZE = 200;
const MIN_GAP_MS = 1000;
const TIMEOUT_MS = 4000;

/** The same shape as `Place` in the web app (`features/map/places.ts`). */
export interface GeocodePlace {
  name: string;
  lat: number;
  lon: number;
  kind: 'address' | 'street' | 'poi';
  area: string;
  number?: string;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, unknown>;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Photon GeoJSON → places; houses as "street + number", duplicates dropped. */
export function photonToPlaces(body: unknown): GeocodePlace[] {
  const features = (body as { features?: PhotonFeature[] } | null)?.features ?? [];
  const out: GeocodePlace[] = [];
  const seen = new Set<string>();
  for (const f of features) {
    const [lon, lat] = f.geometry?.coordinates ?? [];
    const p = f.properties ?? {};
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;
    const area = text(p['locality']) || text(p['district']) || text(p['city']);
    const number = text(p['housenumber']);
    const street = text(p['street']);
    let place: GeocodePlace;
    if (number && street) {
      place = { name: street, number, lat, lon, kind: 'address', area };
    } else if (text(p['type']) === 'street' && text(p['name'])) {
      place = { name: text(p['name']), lat, lon, kind: 'street', area };
    } else if (text(p['name'])) {
      place = { name: text(p['name']), lat, lon, kind: 'poi', area };
    } else continue;
    const key = `${place.name}|${place.number ?? ''}|${place.area}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(place);
  }
  return out;
}

export interface GeocodeOptions {
  /** Injected in tests. */
  fetch?: typeof fetch;
  url?: string;
}

export function registerGeocode(app: FastifyInstance, options: GeocodeOptions = {}): void {
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const url = options.url ?? DEFAULT_URL;
  const cache = new Map<string, GeocodePlace[]>();
  let queue: Promise<unknown> = Promise.resolve();
  let lastCall = 0;

  /** One call at a time, at least MIN_GAP_MS apart. */
  function spaced<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(async () => {
      const wait = lastCall + MIN_GAP_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastCall = Date.now();
      return task();
    });
    queue = run.catch(() => undefined);
    return run;
  }

  app.get<{ Querystring: { q?: string } }>('/api/geocode', async (request, reply) => {
    const q = (request.query.q ?? '').trim().replace(/\s+/g, ' ');
    if (q.length < 2 || q.length > 100) return reply.code(400).send({ error: 'invalid query' });
    const key = q.toLowerCase();
    const cached = cache.get(key);
    if (cached) return { results: cached };
    const params = new URLSearchParams({ q, limit: '6', bbox: BBOX });
    try {
      const results = await spaced(async () => {
        const res = await doFetch(`${url}?${params}`, {
          headers: { 'user-agent': 'SOSok (crisis app, address search)' },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`photon HTTP ${res.status}`);
        return photonToPlaces(await res.json());
      });
      cache.set(key, results);
      if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
      return { results };
    } catch (err) {
      request.log.warn({ err }, 'geocode failed');
      return reply.code(502).send({ results: [] });
    }
  });
}
