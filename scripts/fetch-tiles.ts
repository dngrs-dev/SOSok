/**
 * Extracts a Warsaw-only vector basemap from the daily Protomaps planet build
 * and writes it to apps/web/public/map/warsaw.pmtiles.
 *
 * This is a small TypeScript replacement for `pmtiles extract`: it reads only
 * the needed tiles via HTTP range requests and writes a clustered PMTiles v3
 * archive, so nobody needs the Go CLI. The output is committed to the repo.
 *
 * Usage: pnpm fetch-tiles [--maxzoom 13] [--build 20261201]
 *
 * maxzoom 13 keeps the file around 13 MB; MapLibre overzooms it for street level.
 */
import { mkdir, open, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { PMTiles, zxyToTileId, type RangeResponse, type Source } from 'pmtiles';

/** Warsaw bounding box: west, south, east, north. */
const BBOX = { w: 20.85, s: 52.09, e: 21.28, n: 52.37 } as const;
const CENTER = { lon: 21.012, lat: 52.23, zoom: 12 } as const;
const CONCURRENCY = 16;
const HEADER_SIZE = 127;
const MAX_ROOT_DIR = 16384 - HEADER_SIZE;
const GZIP = 2;

interface Entry {
  tileId: number;
  offset: number;
  length: number;
  runLength: number;
}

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

function tilesInBbox(maxZoom: number): Array<[number, number, number]> {
  const tiles: Array<[number, number, number]> = [];
  for (let z = 0; z <= maxZoom; z++) {
    const x0 = lonToTileX(BBOX.w, z);
    const x1 = lonToTileX(BBOX.e, z);
    const y0 = latToTileY(BBOX.n, z);
    const y1 = latToTileY(BBOX.s, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([z, x, y]);
  }
  return tiles;
}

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

function writeVarint(out: number[], value: number): void {
  let n = value;
  while (n >= 0x80) {
    out.push((n % 0x80) | 0x80);
    n = Math.floor(n / 0x80);
  }
  out.push(n);
}

/** Serialises a PMTiles v3 directory (spec §4) and gzips it. */
function serializeDirectory(entries: Entry[]): Uint8Array {
  const out: number[] = [];
  writeVarint(out, entries.length);
  let lastId = 0;
  for (const e of entries) {
    writeVarint(out, e.tileId - lastId);
    lastId = e.tileId;
  }
  for (const e of entries) writeVarint(out, e.runLength);
  for (const e of entries) writeVarint(out, e.length);
  entries.forEach((e, i) => {
    const prev = entries[i - 1];
    if (prev && e.offset === prev.offset + prev.length) writeVarint(out, 0);
    else writeVarint(out, e.offset + 1);
  });
  return gzipSync(Uint8Array.from(out));
}

function e7(value: number): number {
  return Math.round(value * 1e7);
}

/** Node file source so the written archive can be verified with the same library. */
class NodeFileSource implements Source {
  constructor(private readonly path: string) {}
  getKey(): string {
    return this.path;
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const fh = await open(this.path, 'r');
    try {
      const buf = Buffer.alloc(length);
      await fh.read(buf, 0, length, offset);
      return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
    } finally {
      await fh.close();
    }
  }
}

async function main(): Promise<void> {
  const maxZoom = Number(arg('maxzoom') ?? 13);
  const build = await findLatestBuild();
  const url = `https://build.protomaps.com/${build}.pmtiles`;
  console.log(`Source: ${url}, maxzoom ${maxZoom}`);

  const source = new PMTiles(url);
  const header = await source.getHeader();
  const metadata = (await source.getMetadata()) as Record<string, unknown>;

  const wanted = tilesInBbox(Math.min(maxZoom, header.maxZoom));
  console.log(`Fetching ${wanted.length} tiles ...`);

  const tiles: Array<{ tileId: number; data: Uint8Array }> = [];
  let done = 0;
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < wanted.length) {
      const [z, x, y] = wanted[cursor++]!;
      const tile = await source.getZxy(z, x, y);
      if (tile)
        tiles.push({ tileId: zxyToTileId(z, x, y), data: gzipSync(new Uint8Array(tile.data)) });
      done++;
      if (done % 100 === 0) console.log(`  ${done}/${wanted.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  tiles.sort((a, b) => a.tileId - b.tileId);

  // Tile data section (clustered: ordered by tile id, identical tiles shared).
  const entries: Entry[] = [];
  const chunks: Uint8Array[] = [];
  const byHash = new Map<string, { offset: number; length: number }>();
  let dataLength = 0;
  for (const t of tiles) {
    const key = Buffer.from(t.data).toString('base64');
    const existing = byHash.get(key);
    const last = entries[entries.length - 1];
    if (existing) {
      if (last && last.offset === existing.offset && last.tileId + last.runLength === t.tileId) {
        last.runLength++;
      } else {
        entries.push({ tileId: t.tileId, ...existing, runLength: 1 });
      }
      continue;
    }
    const loc = { offset: dataLength, length: t.data.length };
    byHash.set(key, loc);
    entries.push({ tileId: t.tileId, ...loc, runLength: 1 });
    chunks.push(t.data);
    dataLength += t.data.length;
  }

  const rootDir = serializeDirectory(entries);
  if (rootDir.length > MAX_ROOT_DIR) {
    throw new Error(`Root directory too large (${rootDir.length} B); lower --maxzoom`);
  }
  const meta = gzipSync(
    Buffer.from(
      JSON.stringify({
        ...metadata,
        description: `Warsaw extract of Protomaps build ${build}`,
        attribution: '<a href="https://openstreetmap.org/copyright">© OpenStreetMap</a>',
      }),
    ),
  );

  const rootOffset = HEADER_SIZE;
  const metaOffset = rootOffset + rootDir.length;
  const dataOffset = metaOffset + meta.length;

  const head = Buffer.alloc(HEADER_SIZE);
  head.write('PMTiles', 0, 'ascii');
  head.writeUInt8(3, 7);
  head.writeBigUInt64LE(BigInt(rootOffset), 8);
  head.writeBigUInt64LE(BigInt(rootDir.length), 16);
  head.writeBigUInt64LE(BigInt(metaOffset), 24);
  head.writeBigUInt64LE(BigInt(meta.length), 32);
  head.writeBigUInt64LE(BigInt(dataOffset), 40); // leaf directories: none
  head.writeBigUInt64LE(0n, 48);
  head.writeBigUInt64LE(BigInt(dataOffset), 56);
  head.writeBigUInt64LE(BigInt(dataLength), 64);
  head.writeBigUInt64LE(BigInt(tiles.length), 72);
  head.writeBigUInt64LE(BigInt(entries.length), 80);
  head.writeBigUInt64LE(BigInt(chunks.length), 88);
  head.writeUInt8(1, 96); // clustered
  head.writeUInt8(GZIP, 97); // internal compression
  head.writeUInt8(GZIP, 98); // tile compression
  head.writeUInt8(header.tileType, 99);
  head.writeUInt8(0, 100);
  head.writeUInt8(Math.min(maxZoom, header.maxZoom), 101);
  head.writeInt32LE(e7(BBOX.w), 102);
  head.writeInt32LE(e7(BBOX.s), 106);
  head.writeInt32LE(e7(BBOX.e), 110);
  head.writeInt32LE(e7(BBOX.n), 114);
  head.writeUInt8(CENTER.zoom, 118);
  head.writeInt32LE(e7(CENTER.lon), 119);
  head.writeInt32LE(e7(CENTER.lat), 123);

  const here = dirname(fileURLToPath(import.meta.url));
  const out = resolve(here, '../apps/web/public/map/warsaw.pmtiles');
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, Buffer.concat([head, rootDir, meta, ...chunks]));
  const size = (await stat(out)).size;
  console.log(
    `Wrote ${out}: ${(size / 1e6).toFixed(1)} MB, ${tiles.length} tiles, ${chunks.length} unique`,
  );

  // Self-check: read the archive back and compare one tile per zoom level.
  const check = new PMTiles(new NodeFileSource(out));
  for (let z = 0; z <= Math.min(maxZoom, header.maxZoom); z++) {
    const x = lonToTileX(CENTER.lon, z);
    const y = latToTileY(CENTER.lat, z);
    const [a, b] = await Promise.all([source.getZxy(z, x, y), check.getZxy(z, x, y)]);
    const same = !!a && !!b && Buffer.from(a.data).equals(Buffer.from(b.data));
    if (!same) throw new Error(`Verification failed at ${z}/${x}/${y}`);
  }
  console.log('Verified: written tiles match the source.');
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
