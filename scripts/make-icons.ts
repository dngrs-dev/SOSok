/**
 * Generates the PWA icons (PNG) without any image library:
 * a red rounded square with a white cross. Run with: pnpm make-icons
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const RED = [215, 0, 21] as const;
const WHITE = [255, 255, 255] as const;
const SAMPLES = 4;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size: number, rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Returns the colour at a normalised point (0..1) or null for transparent. */
function shade(x: number, y: number, maskable: boolean): readonly number[] | null {
  const radius = maskable ? 0 : 0.22;
  const inset = maskable ? 0 : 0.02;
  const dx = Math.max(inset + radius - x, 0, x - (1 - inset - radius));
  const dy = Math.max(inset + radius - y, 0, y - (1 - inset - radius));
  if (x < inset || y < inset || x > 1 - inset || y > 1 - inset) return null;
  if (radius > 0 && dx * dx + dy * dy > radius * radius) return null;
  // Cross: smaller inside the maskable safe zone (80%).
  const arm = maskable ? 0.11 : 0.13;
  const len = maskable ? 0.27 : 0.32;
  const inCross =
    (Math.abs(x - 0.5) < arm && Math.abs(y - 0.5) < len) ||
    (Math.abs(y - 0.5) < arm && Math.abs(x - 0.5) < len);
  return inCross ? WHITE : RED;
}

function render(size: number, maskable: boolean): Buffer {
  const rgba = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const c = shade(
            (px + (sx + 0.5) / SAMPLES) / size,
            (py + (sy + 0.5) / SAMPLES) / size,
            maskable,
          );
          if (!c) continue;
          r += c[0]!;
          g += c[1]!;
          b += c[2]!;
          a += 1;
        }
      }
      const i = (py * size + px) * 4;
      if (a > 0) {
        rgba[i] = Math.round(r / a);
        rgba[i + 1] = Math.round(g / a);
        rgba[i + 2] = Math.round(b / a);
      }
      rgba[i + 3] = Math.round((a / (SAMPLES * SAMPLES)) * 255);
    }
  }
  return encodePng(size, rgba);
}

async function main(): Promise<void> {
  const here = dirname(fileURLToPath(import.meta.url));
  const dir = resolve(here, '../apps/web/public/icons');
  await mkdir(dir, { recursive: true });
  await writeFile(resolve(dir, 'icon-192.png'), render(192, false));
  await writeFile(resolve(dir, 'icon-512.png'), render(512, false));
  await writeFile(resolve(dir, 'icon-maskable-512.png'), render(512, true));
  console.log(`Icons written to ${dir}`);
}

void main();
