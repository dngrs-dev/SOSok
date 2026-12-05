import type { Resource, ResourceType } from '@sosok/shared';

export const POI_URL = `${import.meta.env.BASE_URL}data/poi.geojson`;

interface PoiFeature {
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: { id: string; type: ResourceType; name: string; source: Resource['source'] };
}

interface PoiCollection {
  features: PoiFeature[];
}

const RESOURCE_TYPES = new Set<ResourceType>([
  'water',
  'power',
  'meds',
  'shelter',
  'hospital',
  'food',
  'charging',
]);

/**
 * Converts the committed `poi.geojson` into `Resource` records.
 * OSM data carries no live status, so every point starts as `unknown`.
 */
export function parsePoi(collection: PoiCollection): Resource[] {
  const out: Resource[] = [];
  for (const f of collection.features) {
    const [lon, lat] = f.geometry.coordinates;
    const { id, type, name, source } = f.properties;
    if (!RESOURCE_TYPES.has(type) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({
      id,
      type,
      name,
      lat,
      lon,
      status: 'unknown',
      statusConfirmedAt: 0,
      confirmations: [],
      source,
    });
  }
  return out;
}

export async function loadPoiResources(): Promise<Resource[]> {
  const res = await fetch(POI_URL);
  if (!res.ok) throw new Error(`POI request failed: ${res.status}`);
  return parsePoi((await res.json()) as PoiCollection);
}
