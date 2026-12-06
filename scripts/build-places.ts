/**
 * Builds the offline address index apps/web/public/data/places.json from the
 * Protomaps planet build: every named street, neighbourhood and named place
 * in Warsaw, one point each, so the phone can find "Czerniakowska" with no
 * network. House numbers are not in the basemap; the app asks the server for
 * them when it is online (`/api/geocode`).
 *
 * Reads only the zoom-14 tiles over Warsaw (HTTP range requests), where the
 * basemap still has every residential street. The output is committed.
 *
 * Usage: pnpm build-places [--build 20261201]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';

/** Warsaw bounding box, the same as the basemap: west, south, east, north. */
const BBOX = { w: 20.85, s: 52.09, e: 21.28, n: 52.37 } as const;
const ZOOM = 14;
const CONCURRENCY = 16;
/** Stretches of a street whose vertices come this close are one street. */
const SAME_STREET_M = 600;
/** Named places closer than this with the same name are one place. */
const SAME_PLACE_M = 400;

/** Road kinds people give as an address (no tracks, cycleways or footpaths). */
const STREET_KINDS = new Set(['highway', 'major_road', 'minor_road']);
const STREET_DETAILS_SKIPPED = new Set(['service', 'track', 'cycleway', 'footway', 'path']);
/** Neighbourhood names shown under a street and searchable on their own. */
const AREA_KINDS = new Set(['neighbourhood', 'macrohood', 'locality', 'borough', 'suburb']);
/** Places people know by name and could give as "where". */
const POI_KINDS = new Set([
  'hospital',
  'clinic',
  'university',
  'college',
  'school',
  'park',
  'stadium',
  'station',
  'train_station',
  'bus_station',
  'townhall',
  'police',
  'fire_station',
  'place_of_worship',
  'library',
  'marketplace',
  'mall',
  'museum',
  'theatre',
  'zoo',
  'attraction',
  'sports_centre',
]);

type Kind = 'street' | 'area' | 'poi';

interface Point {
  lat: number;
  lon: number;
}

/** One searchable entry: [name, lat, lon, kind, area name]. */
type Entry = [string, number, number, Kind, string];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function lonToTileX(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}

function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z);
}

function metres(a: Point, b: Point): number {
  const k = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  const dx = (a.lon - b.lon) * 111_320 * k;
  const dy = (a.lat - b.lat) * 110_540;
  return Math.hypot(dx, dy);
}

const inBbox = (p: Point) =>
  p.lon >= BBOX.w && p.lon <= BBOX.e && p.lat >= BBOX.s && p.lat <= BBOX.n;
const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

async function findLatestBuild(): Promise<string> {
  const explicit = arg('build');
  if (explicit) return explicit;
  for (let back = 0; back < 14; back++) {
    const d = new Date(Date.now() - back * 86_400_000);
    const name = d.toISOString().slice(0, 10).replaceAll('-', '');
    const res = await fetch(`https://build.protomaps.com/${name}.pmtiles`, { method: 'HEAD' });
    if (res.ok) return name;
  }
  throw new Error('No Protomaps build found in the last 14 days; pass --build YYYYMMDD');
}

/** Feature geometry as lon/lat points (every vertex of every part). */
function vertices(feature: VectorTileFeature, x: number, y: number): Point[] {
  const geo = feature.toGeoJSON(x, y, ZOOM).geometry;
  const out: Point[] = [];
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number') {
      out.push({ lon: c[0] as number, lat: c[1] as number });
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  if ('coordinates' in geo) walk(geo.coordinates);
  return out;
}

interface Stretch {
  points: Point[];
  centre: Point;
}

function centreOf(points: Point[]): Point {
  const lat = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const lon = points.reduce((s, p) => s + p.lon, 0) / points.length;
  return { lat, lon };
}

/** Thinned vertices: enough to tell whether two stretches touch. */
function sample(points: Point[]): Point[] {
  const step = Math.max(1, Math.floor(points.length / 12));
  return points.filter((_, i) => i % step === 0 || i === points.length - 1);
}

/**
 * Stretches of one name that touch (directly or through others) form one
 * street; the same name far away (another district) stays a separate entry.
 */
function connected(stretches: Stretch[]): Stretch[][] {
  const parent = stretches.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const samples = stretches.map((st) => sample(st.points));
  for (let i = 0; i < stretches.length; i++) {
    for (let j = i + 1; j < stretches.length; j++) {
      if (find(i) === find(j)) continue;
      // Cheap reject: centres further apart than both stretches could reach.
      if (metres(stretches[i]!.centre, stretches[j]!.centre) > 8000) continue;
      const touch = samples[i]!.some((p) => samples[j]!.some((q) => metres(p, q) < SAME_STREET_M));
      if (touch) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, Stretch[]>();
  stretches.forEach((st, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), st]);
  });
  return [...groups.values()];
}

/** The vertex nearest the middle, so the pin lands on the street itself. */
function onStreet(points: Point[]): Point {
  const c = centreOf(points);
  let best = points[0]!;
  for (const p of points) if (metres(p, c) < metres(best, c)) best = p;
  return best;
}

async function main(): Promise<void> {
  const build = await findLatestBuild();
  const source = new PMTiles(`https://build.protomaps.com/${build}.pmtiles`);
  const tiles: Array<[number, number]> = [];
  for (let x = lonToTileX(BBOX.w, ZOOM); x <= lonToTileX(BBOX.e, ZOOM); x++) {
    for (let y = latToTileY(BBOX.n, ZOOM); y <= latToTileY(BBOX.s, ZOOM); y++) tiles.push([x, y]);
  }
  console.log(`Source: build ${build}, ${tiles.length} tiles at z${ZOOM}`);

  const streets = new Map<string, Stretch[]>();
  const areas: Array<{ name: string; at: Point; rank: number }> = [];
  const pois: Array<{ name: string; at: Point }> = [];

  let cursor = 0;
  let done = 0;
  async function worker(): Promise<void> {
    while (cursor < tiles.length) {
      const [x, y] = tiles[cursor++]!;
      const tile = await source.getZxy(ZOOM, x, y);
      done++;
      if (done % 100 === 0) console.log(`  ${done}/${tiles.length}`);
      if (!tile) continue;
      let data = new Uint8Array(tile.data);
      if (data[0] === 0x1f) data = new Uint8Array(gunzipSync(data));
      const vt = new VectorTile(new PbfReader(data));

      const roads = vt.layers['roads'];
      for (let i = 0; roads && i < roads.length; i++) {
        const f = roads.feature(i);
        const name = f.properties['name'];
        if (typeof name !== 'string' || !name.trim()) continue;
        if (!STREET_KINDS.has(String(f.properties['kind']))) continue;
        if (STREET_DETAILS_SKIPPED.has(String(f.properties['kind_detail']))) continue;
        const points = vertices(f, x, y).filter(inBbox);
        if (points.length === 0) continue;
        const list = streets.get(name) ?? [];
        list.push({ points, centre: centreOf(points) });
        streets.set(name, list);
      }

      const places = vt.layers['places'];
      for (let i = 0; places && i < places.length; i++) {
        const f = places.feature(i);
        const name = f.properties['name'];
        const kind = String(f.properties['kind_detail'] ?? f.properties['kind']);
        if (typeof name !== 'string' || !AREA_KINDS.has(kind) || name === 'Warszawa') continue;
        const at = vertices(f, x, y)[0];
        if (at && inBbox(at))
          areas.push({ name, at, rank: Number(f.properties['min_zoom'] ?? 20) });
      }

      const poiLayer = vt.layers['pois'];
      for (let i = 0; poiLayer && i < poiLayer.length; i++) {
        const f = poiLayer.feature(i);
        const name = f.properties['name'];
        if (typeof name !== 'string' || !POI_KINDS.has(String(f.properties['kind']))) continue;
        const at = vertices(f, x, y)[0];
        if (at && inBbox(at)) pois.push({ name, at });
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  // Neighbourhoods: one point per name (tiles repeat labels near their edges).
  const areaList: typeof areas = [];
  for (const a of areas.sort((p, q) => p.rank - q.rank)) {
    if (!areaList.some((b) => b.name === a.name && metres(a.at, b.at) < 3000)) areaList.push(a);
  }
  const areaOf = (p: Point): string => {
    let best: (typeof areaList)[number] | undefined;
    for (const a of areaList) if (!best || metres(p, a.at) < metres(p, best.at)) best = a;
    return best && metres(p, best.at) < 4000 ? best.name : '';
  };

  const entries: Entry[] = [];
  for (const [name, stretches] of streets) {
    for (const g of connected(stretches)) {
      const at = onStreet(g.flatMap((s) => s.points));
      entries.push([name, round5(at.lat), round5(at.lon), 'street', areaOf(at)]);
    }
  }
  for (const a of areaList) entries.push([a.name, round5(a.at.lat), round5(a.at.lon), 'area', '']);
  const kept: typeof pois = [];
  for (const p of pois) {
    if (!kept.some((k) => k.name === p.name && metres(k.at, p.at) < SAME_PLACE_M)) kept.push(p);
  }
  for (const p of kept) {
    entries.push([p.name, round5(p.at.lat), round5(p.at.lon), 'poi', areaOf(p.at)]);
  }
  entries.sort((a, b) => a[0].localeCompare(b[0], 'pl'));

  const here = dirname(fileURLToPath(import.meta.url));
  const out = resolve(here, '../apps/web/public/data/places.json');
  await mkdir(dirname(out), { recursive: true });
  const json = `${JSON.stringify(entries)}\n`;
  await writeFile(out, json);
  const count = (k: Kind) => entries.filter((e) => e[3] === k).length;
  console.log(
    `Wrote ${out}: ${(json.length / 1e3).toFixed(0)} KB, ${count('street')} streets, ` +
      `${count('area')} areas, ${count('poi')} places`,
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
