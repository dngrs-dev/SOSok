/**
 * Device identity and signatures (Ed25519 via tweetnacl).
 *
 * - Every device has an Ed25519 key pair kept in IndexedDB.
 * - `deviceId` is derived from the public key, so a device cannot claim
 *   another device's id without its secret key.
 * - Ops and staff broadcasts are signed over a canonical JSON encoding.
 */
import nacl from 'tweetnacl';
import type { Broadcast, Op, VolunteerPresence } from './types.js';

export interface DeviceKeys {
  /** base64 */
  publicKey: string;
  /** base64 (64 bytes: seed + public key) */
  secretKey: string;
}

const enc = new TextEncoder();

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromBase64(value: string): Uint8Array {
  const s = atob(value);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** JSON with object keys sorted recursively, so both sides sign the same bytes. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** New random device key pair. */
export function generateDeviceKeys(): DeviceKeys {
  const kp = nacl.sign.keyPair();
  return { publicKey: toBase64(kp.publicKey), secretKey: toBase64(kp.secretKey) };
}

/** Deterministic key pair from a 32-byte seed (tests, HQ key from env). */
export function deviceKeysFromSeed(seed: Uint8Array): DeviceKeys {
  const kp = nacl.sign.keyPair.fromSeed(seed);
  return { publicKey: toBase64(kp.publicKey), secretKey: toBase64(kp.secretKey) };
}

/** `deviceId` = first 12 bytes of SHA-512(publicKey), base64url (16 chars). */
export function deviceIdFromPublicKey(publicKey: string): string {
  return toBase64Url(nacl.hash(fromBase64(publicKey)).slice(0, 12));
}

function signBytes(message: string, secretKey: string): string {
  return toBase64(nacl.sign.detached(enc.encode(message), fromBase64(secretKey)));
}

function verifyBytes(message: string, sig: string, publicKey: string): boolean {
  try {
    const pk = fromBase64(publicKey);
    const s = fromBase64(sig);
    if (pk.length !== nacl.sign.publicKeyLength || s.length !== nacl.sign.signatureLength)
      return false;
    return nacl.sign.detached.verify(enc.encode(message), s, pk);
  } catch {
    return false;
  }
}

/** The signed part of an op: everything except `sig`. */
export function opSigningPayload(op: Op): string {
  const { sig: _sig, ...rest } = op;
  return canonicalJson(rest);
}

export function signOp(op: Op, keys: DeviceKeys): Op {
  return { ...op, sig: signBytes(opSigningPayload(op), keys.secretKey) };
}

export function verifyOp(op: Op, publicKey: string): boolean {
  if (!op.sig) return false;
  if (deviceIdFromPublicKey(publicKey) !== op.deviceId) return false;
  return verifyBytes(opSigningPayload(op), op.sig, publicKey);
}

export function broadcastSigningPayload(b: Omit<Broadcast, 'sig'>): string {
  return canonicalJson({ id: b.id, seq: b.seq, kind: b.kind, payload: b.payload ?? null });
}

export function signBroadcast(b: Omit<Broadcast, 'sig'>, keys: DeviceKeys): Broadcast {
  return { ...b, sig: signBytes(broadcastSigningPayload(b), keys.secretKey) };
}

/** Verify a staff broadcast against the pinned HQ public key. */
export function verifyBroadcast(b: Broadcast, hqPublicKey: string): boolean {
  return verifyBytes(broadcastSigningPayload(b), b.sig, hqPublicKey);
}

function volunteerPresencePayload(presence: Omit<VolunteerPresence, 'sig'>): string {
  // Unset fields drop out of canonical JSON, so a presence without a name or
  // location signs the same bytes as before they existed.
  const { hlc, available, lat, lon, name } = presence;
  return `SOSok volunteer presence v1 ${canonicalJson({ hlc, available, lat, lon, name })}`;
}

export function signVolunteerPresence(
  presence: Omit<VolunteerPresence, 'sig'>,
  keys: DeviceKeys,
): VolunteerPresence {
  return { ...presence, sig: signBytes(volunteerPresencePayload(presence), keys.secretKey) };
}

export function verifyVolunteerPresence(presence: VolunteerPresence, publicKey: string): boolean {
  return verifyBytes(volunteerPresencePayload(presence), presence.sig, publicKey);
}
