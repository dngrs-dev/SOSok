/**
 * OSM resources from the PWA's `poi.geojson` (built into `apps/web/dist/data`).
 * Phones ship the same file; the server loads it so verification sees every
 * shelter and hospital, not only resources that received ops.
 */
import { existsSync, readFileSync } from 'node:fs';
import { type Resource, RESOURCE_SOURCES, RESOURCE_TYPES } from '@sosok/shared';

interface PoiFeature {
  geometry?: { type?: string; coordinates?: unknown };
  properties?: { id?: unknown; type?: unknown; name?: unknown; source?: unknown };
}

const TYPES = new Set<string>(RESOURCE_TYPES);
const SOURCES = new Set<string>(RESOURCE_SOURCES);

/** GeoJSON points → resources with status `unknown` (no live data in OSM). */
export function parsePoi(collection: { features?: PoiFeature[] }): Resource[] {
  const out: Resource[] = [];
  for (const f of collection.features ?? []) {
    const coords = f.geometry?.type === 'Point' ? f.geometry.coordinates : undefined;
    const p = f.properties ?? {};
    if (!Array.isArray(coords) || typeof p.id !== 'string' || typeof p.type !== 'string') continue;
    const [lon, lat] = coords as unknown[];
    if (typeof lat !== 'number' || typeof lon !== 'number' || !TYPES.has(p.type)) continue;
    out.push({
      id: p.id,
      type: p.type as Resource['type'],
      name: typeof p.name === 'string' ? p.name : '',
      lat,
      lon,
      status: 'unknown',
      statusConfirmedAt: 0,
      confirmations: [],
      source:
        typeof p.source === 'string' && SOURCES.has(p.source)
          ? (p.source as Resource['source'])
          : 'osm',
    });
  }
  return out;
}

/** Load `poi.geojson` if it exists; an absent or broken file gives []. */
export function loadPoiFile(path: string): Resource[] {
  if (!existsSync(path)) return [];
  try {
    return parsePoi(JSON.parse(readFileSync(path, 'utf8')) as { features?: PoiFeature[] });
  } catch {
    return [];
  }
}
