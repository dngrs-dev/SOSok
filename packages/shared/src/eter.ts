/**
 * "Eter" (PLAN.md F5, P2): a signed HQ announcement small enough to travel as
 * sound (ggwave carries at most 140 bytes per transmission).
 *
 *   [0x45 'E'][version 1][seq uint32][kind 1B][text length 1B][text ≤ 60 B][Ed25519 sig 64 B]
 *
 * The signature covers every byte before it and is made with the HQ key, so
 * phones accept only announcements HQ really sent; anything forged or
 * damaged is rejected.
 */
import nacl from 'tweetnacl';
import { fromBase64 } from './crypto.js';
import type { BroadcastKind } from './types.js';

const MAGIC = 0x45;
const VERSION = 1;
const HEADER_BYTES = 8;
const SIG_BYTES = 64;
const KINDS: readonly BroadcastKind[] = ['alert', 'resource_update', 'info'];

/** Max UTF-8 bytes of announcement text in one sound packet. */
export const ETER_MAX_TEXT_BYTES = 60;
/** ggwave's payload limit. */
export const ETER_MAX_PACKET_BYTES = 140;

export interface EterMessage {
  seq: number;
  kind: BroadcastKind;
  text: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

/** Cuts text to at most `max` UTF-8 bytes without splitting a character. */
export function truncateUtf8(text: string, max: number): string {
  let out = '';
  let size = 0;
  for (const ch of text.trim()) {
    const n = encoder.encode(ch).length;
    if (size + n > max) break;
    out += ch;
    size += n;
  }
  return out;
}

function unsigned(message: EterMessage): Uint8Array {
  const kind = KINDS.indexOf(message.kind);
  if (kind < 0) throw new RangeError(`unknown kind ${message.kind}`);
  if (!Number.isInteger(message.seq) || message.seq < 0 || message.seq > 0xffffffff) {
    throw new RangeError('seq must be a uint32');
  }
  const text = encoder.encode(truncateUtf8(message.text, ETER_MAX_TEXT_BYTES));
  const bytes = new Uint8Array(HEADER_BYTES + text.length);
  const view = new DataView(bytes.buffer);
  bytes[0] = MAGIC;
  bytes[1] = VERSION;
  view.setUint32(2, message.seq);
  bytes[6] = kind;
  bytes[7] = text.length;
  bytes.set(text, HEADER_BYTES);
  return bytes;
}

/** Signed packet for ggwave; the text is cut to 60 bytes. */
export function encodeEter(message: EterMessage, hqSecretKey: string): Uint8Array {
  const body = unsigned(message);
  const sig = nacl.sign.detached(body, fromBase64(hqSecretKey));
  const packet = new Uint8Array(body.length + SIG_BYTES);
  packet.set(body);
  packet.set(sig, body.length);
  return packet;
}

/** The announcement, or `null` when the packet is malformed or not signed by HQ. */
export function decodeEter(packet: Uint8Array, hqPublicKey: string): EterMessage | null {
  if (packet.length < HEADER_BYTES + SIG_BYTES || packet.length > ETER_MAX_PACKET_BYTES) {
    return null;
  }
  if (packet[0] !== MAGIC || packet[1] !== VERSION) return null;
  const textLength = packet[7]!;
  if (packet.length !== HEADER_BYTES + textLength + SIG_BYTES) return null;
  const kind = KINDS[packet[6]!];
  if (!kind) return null;
  const body = packet.subarray(0, HEADER_BYTES + textLength);
  const sig = packet.subarray(HEADER_BYTES + textLength);
  try {
    if (!nacl.sign.detached.verify(body, sig, fromBase64(hqPublicKey))) return null;
  } catch {
    return null; // malformed public key
  }
  let text: string;
  try {
    text = decoder.decode(packet.subarray(HEADER_BYTES, HEADER_BYTES + textLength));
  } catch {
    return null;
  }
  const seq = new DataView(packet.buffer, packet.byteOffset).getUint32(2);
  return { seq, kind, text };
}
