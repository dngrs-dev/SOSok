/** Which HQ announcement a phone shows (pure, tested). */
import type { BroadcastKind } from '@sosok/shared';

export interface ReceivedBroadcast {
  id: string;
  seq: number;
  kind: BroadcastKind;
  payload: unknown;
  receivedAt: number;
}

/** Announcements older than this are history, not news. */
export const BROADCAST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Text of an announcement; the dashboard sends `{ message }`. */
export function broadcastMessage(payload: unknown): string | undefined {
  if (typeof payload === 'string') return payload.trim() || undefined;
  if (payload && typeof payload === 'object') {
    const { message, text } = payload as { message?: unknown; text?: unknown };
    const value = typeof message === 'string' ? message : typeof text === 'string' ? text : '';
    return value.trim() || undefined;
  }
  return undefined;
}

/** Newest fresh announcement with text that the user has not closed. */
export function currentBroadcast<T extends ReceivedBroadcast>(
  rows: readonly T[],
  dismissed: ReadonlySet<string>,
  now: number,
): T | undefined {
  return [...rows]
    .sort((a, b) => b.seq - a.seq)
    .find(
      (b) =>
        !dismissed.has(b.id) &&
        now - b.receivedAt < BROADCAST_MAX_AGE_MS &&
        broadcastMessage(b.payload) !== undefined,
    );
}
