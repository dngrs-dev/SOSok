/**
 * Pure helpers for the sync engine and peer channels (HTTP, QR, sound).
 */
import { compareHlc } from './hlc.js';
import type { Op, PeerVector } from './types.js';

/** Byte length of a value serialised as JSON (UTF-8). */
export function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/** Send order: priority first (0 = SOS), then oldest HLC first. */
export function compareOpsForSend(a: Op, b: Op): number {
  return a.priority - b.priority || compareHlc(a.hlc, b.hlc) || (a.opId < b.opId ? -1 : 1);
}

export function sortForSend(ops: readonly Op[]): Op[] {
  return [...ops].sort(compareOpsForSend);
}

/**
 * Take the longest prefix of `ops` (in send order) whose JSON array fits in
 * `maxBytes`. Always returns at least one op if any are given, so a single
 * oversized op cannot block the queue forever (the server rejects it).
 */
export function takeBatch(ops: readonly Op[], maxBytes: number): Op[] {
  const sorted = sortForSend(ops);
  const batch: Op[] = [];
  let size = 2; // "[]"
  for (const op of sorted) {
    const opSize = jsonBytes(op) + (batch.length > 0 ? 1 : 0); // comma
    if (batch.length > 0 && size + opSize > maxBytes) break;
    batch.push(op);
    size += opSize;
  }
  return batch;
}

/**
 * Exponential backoff with full jitter: random in [base, min(max, base·2^attempt)].
 * `random` is injectable for tests.
 */
export function backoffDelay(
  attempt: number,
  { baseMs = 1000, maxMs = 60_000, random = Math.random } = {},
): number {
  const ceiling = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  return Math.round(baseMs + (ceiling - baseMs) * random());
}

/** Highest HLC seen per device. */
export function peerVectorOf(ops: Iterable<Pick<Op, 'deviceId' | 'hlc'>>): PeerVector {
  const vector: PeerVector = {};
  for (const op of ops) {
    const seen = vector[op.deviceId];
    if (!seen || compareHlc(op.hlc, seen) > 0) vector[op.deviceId] = op.hlc;
  }
  return vector;
}

/** Ops the peer with `vector` has not seen yet, in send order. */
export function opsMissingFor(ops: Iterable<Op>, vector: PeerVector): Op[] {
  const missing: Op[] = [];
  for (const op of ops) {
    const seen = vector[op.deviceId];
    if (!seen || compareHlc(op.hlc, seen) > 0) missing.push(op);
  }
  return sortForSend(missing);
}
