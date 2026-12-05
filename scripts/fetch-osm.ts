/**
 * Fetches Warsaw points of interest from the Overpass API (OpenStreetMap)
 * and writes them to apps/web/public/data/poi.geojson.
 *
 * The output is committed to the repo, so the app never needs the network
 * at runtime. Run with: pnpm fetch-osm
 *
 * Every feature has the properties { id, type, name, source } that map
 * directly onto the shared `Resource` type (status is added at runtime).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type ResourceType = 'water' | 'power' | 'meds' | 'shelter' | 'hospital' | 'food' | 'charging';

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface PoiFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: { id: string; type: ResourceType; name: string; source: 'osm' | 'staff' };
}

/** Warsaw bounding box: south, west, north, east. */
const BBOX = '52.09,20.85,52.37,21.28';
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const QUERY = `
[out:json][timeout:120][bbox:${BBOX}];
(
  nwr["amenity"="drinking_water"];
  nwr["amenity"="water_point"];
  nwr["man_made"="water_well"];
  nwr["amenity"="pharmacy"];
  nwr["amenity"="hospital"];
  nwr["amenity"="shelter"];
  nwr["emergency"="assembly_point"];
  nwr["amenity"="townhall"]["name"~"Urząd Dzielnicy|Urząd m.st."];
);
out center tags;
`;

/**
 * `amenity=shelter` in OSM is mostly bus stop roofs and picnic huts.
 * These are useless in a crisis, so only real shelters are kept.
 */
const IGNORED_SHELTER_TYPES = new Set([
  'public_transport',
  'picnic_shelter',
  'field_shelter',
  'lean_to',
  'sun_shelter',
  'weather_shelter',
  'gazebo',
  'pavilion',
  'rock_shelter',
  'changing_rooms',
  'smoking_shelter',
]);

/**
 * Wells that are tagged as private, dry or not drinkable are skipped.
 * Oligocene wells (studnie oligoceńskie) are public and drinkable.
 */
function isUsableWell(tags: Record<string, string>): boolean {
  if (tags['access'] === 'private' || tags['access'] === 'no') return false;
  if (tags['drinking_water'] === 'no') return false;
  if (tags['disused'] === 'yes' || tags['pump'] === 'no') return false;
  return true;
}

function classify(
  tags: Record<string, string>,
): { type: ResourceType; source: 'osm' | 'staff' } | null {
  const amenity = tags['amenity'];
  if (amenity === 'drinking_water' || amenity === 'water_point') {
    return tags['access'] === 'private' ? null : { type: 'water', source: 'osm' };
  }
  if (tags['man_made'] === 'water_well') {
    return isUsableWell(tags) ? { type: 'water', source: 'osm' } : null;
  }
  if (amenity === 'pharmacy') return { type: 'meds', source: 'osm' };
  if (amenity === 'hospital') return { type: 'hospital', source: 'osm' };
  if (tags['emergency'] === 'assembly_point') return { type: 'shelter', source: 'osm' };
  if (amenity === 'shelter') {
    const kind = tags['shelter_type'];
    if (!kind || IGNORED_SHELTER_TYPES.has(kind)) return null;
    return { type: 'shelter', source: 'osm' };
  }
  // Power points are added manually: crisis staff place generators and
  // charging points at district offices (see PLAN.md F2).
  if (amenity === 'townhall') return { type: 'power', source: 'staff' };
  return null;
}

function nameOf(tags: Record<string, string>, type: ResourceType): string {
  const name = tags['name'] ?? tags['official_name'] ?? tags['operator'] ?? '';
  if (type === 'power' && name) return `Agregat: ${name}`;
  return name;
}

async function fetchOverpass(): Promise<OverpassElement[]> {
  let lastError: unknown;
  for (const url of OVERPASS_URLS) {
    try {
      console.log(`Querying ${url} ...`);
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'sosok-fetch-osm',
        },
        body: new URLSearchParams({ data: QUERY }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { elements: OverpassElement[] };
      return json.elements;
    } catch (err) {
      console.warn(`  failed: ${String(err)}`);
      lastError = err;
    }
  }
  throw lastError;
}

function round(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

async function main(): Promise<void> {
  const elements = await fetchOverpass();
  const features: PoiFeature[] = [];
  const seen = new Set<string>();

  for (const el of elements) {
    const tags = el.tags ?? {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat === undefined || lon === undefined) continue;
    const cls = classify(tags);
    if (!cls) continue;
    const id = `osm:${el.type}/${el.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [round(lon), round(lat)] },
      properties: { id, type: cls.type, name: nameOf(tags, cls.type), source: cls.source },
    });
  }

  features.sort((a, b) => a.properties.id.localeCompare(b.properties.id));

  const counts: Record<string, number> = {};
  for (const f of features) counts[f.properties.type] = (counts[f.properties.type] ?? 0) + 1;
  console.log('Features by type:', counts);

  const here = dirname(fileURLToPath(import.meta.url));
  const out = resolve(here, '../apps/web/public/data/poi.geojson');
  await mkdir(dirname(out), { recursive: true });
  const collection = {
    type: 'FeatureCollection',
    attribution: '© OpenStreetMap contributors, ODbL',
    generatedAt: new Date().toISOString(),
    features,
  };
  // One feature per line keeps git diffs readable.
  const body = [
    '{"type":"FeatureCollection",',
    `"attribution":${JSON.stringify(collection.attribution)},`,
    `"generatedAt":${JSON.stringify(collection.generatedAt)},`,
    '"features":[',
    features.map((f) => JSON.stringify(f)).join(',\n'),
    ']}',
    '',
  ].join('\n');
  await writeFile(out, body, 'utf8');
  console.log(`Wrote ${features.length} features to ${out}`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
