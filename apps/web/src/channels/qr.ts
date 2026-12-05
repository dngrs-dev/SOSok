/**
 * Phone-to-phone transfer of ops as an animated QR code (PLAN.md F5).
 *
 * Ops → JSON → deflate → base64url, split into frames
 * `SOSQ1:<checksum>:<index>:<count>:<chunk>`. The receiver collects frames in
 * any order (duplicates are fine), checks the SHA-256 prefix and inflates.
 * No network, no pairing: one phone shows, the other films.
 */
const CHUNK_SIZE = 480;
const MAX_FRAMES = 256;
const MAX_JSON_BYTES = 512 * 1024;
const FRAME = /^SOSQ1:([a-f0-9]{24}):(\d{1,3}):(\d{1,3}):([A-Za-z0-9_-]{1,480})$/;
const encoder = new TextEncoder();

async function checksum(body: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(body)));
  return Array.from(digest.subarray(0, 12), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function makeQrFrames(ops: readonly unknown[]): Promise<string[]> {
  const bytes = encoder.encode(JSON.stringify(ops));
  if (bytes.length > MAX_JSON_BYTES) throw new RangeError('QR transfer is too large');
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (const byte of compressed) binary += String.fromCharCode(byte);
  const body = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const count = Math.ceil(body.length / CHUNK_SIZE);
  if (count > MAX_FRAMES) throw new RangeError('QR transfer is too large');
  const id = await checksum(body);
  return Array.from(
    { length: count },
    (_, i) => `SOSQ1:${id}:${i}:${count}:${body.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)}`,
  );
}

async function unpack(body: string): Promise<unknown[]> {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const binary = atob(body.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  const reader = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader();
  let size = 0;
  let json = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_JSON_BYTES) throw new RangeError('QR data is too large');
      json += decoder.decode(value, { stream: true });
    }
    const result: unknown = JSON.parse(json + decoder.decode());
    if (!Array.isArray(result)) throw new TypeError('Expected an array of operations');
    return result as unknown[];
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

export interface QrProgress<T> {
  received: number;
  total: number;
  /** Present once every frame arrived and the checksum matched. */
  ops?: T[];
}

/**
 * Frame collector for one transfer. Returns progress for each new frame,
 * `undefined` for frames that are not ours, and throws on a damaged transfer
 * (then the next scan starts over).
 */
export function createQrReceiver<T>(parseOp: (value: unknown) => T) {
  const parts = new Map<number, string>();
  let transferId: string | undefined;
  let total = 0;
  let completed = false;

  return async (frame: string): Promise<QrProgress<T> | undefined> => {
    if (completed) return undefined;
    const match = FRAME.exec(frame);
    if (!match) return undefined;
    const [, id = '', indexText = '', totalText = '', chunk = ''] = match;
    const index = Number(indexText);
    const count = Number(totalText);
    if (
      count < 1 ||
      count > MAX_FRAMES ||
      index >= count ||
      (index < count - 1 && chunk.length !== CHUNK_SIZE)
    ) {
      return undefined;
    }
    if (transferId !== undefined && (transferId !== id || total !== count)) return undefined;
    transferId = id;
    total = count;
    parts.set(index, chunk);
    if (parts.size !== total) return { received: parts.size, total };

    completed = true;
    try {
      const body = Array.from({ length: total }, (_, i) => parts.get(i)).join('');
      if ((await checksum(body)) !== id) throw new Error('QR checksum mismatch');
      return { received: total, total, ops: (await unpack(body)).map(parseOp) };
    } catch (error) {
      parts.clear();
      transferId = undefined;
      completed = false;
      throw error;
    }
  };
}
