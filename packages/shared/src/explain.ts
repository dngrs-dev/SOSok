/**
 * Human-readable explanation of a merge conflict for the "Conflicts" demo
 * screen. Returns a reason code (mapped to an i18n key by the UI) plus data.
 */
import { parseHlc } from './hlc.js';
import type { MergeConflict } from './merge.js';

export type ConflictReason =
  /** LWW: the winner was written later (by hybrid logical clock). */
  | 'newer_write'
  /** LWW: same clock time, the higher deviceId wins (deterministic tie-break). */
  | 'tie_higher_device'
  /** Append-only: reports are immutable, the first stored version is kept. */
  | 'immutable_first_write';

export interface ConflictExplanation {
  reason: ConflictReason;
  /** i18n key, e.g. `conflicts.reason.newer_write`. */
  i18nKey: `conflicts.reason.${ConflictReason}`;
  /** How much later the winner was written, ms (0 for ties). */
  deltaMs: number;
}

export function explainConflict(conflict: MergeConflict): ConflictExplanation {
  const w = parseHlc(conflict.winner.hlc);
  const l = parseHlc(conflict.loser.hlc);
  let reason: ConflictReason;
  if (conflict.rule === 'append') reason = 'immutable_first_write';
  else if (w.wall === l.wall && w.counter === l.counter) reason = 'tie_higher_device';
  else reason = 'newer_write';
  return { reason, i18nKey: `conflicts.reason.${reason}`, deltaMs: Math.max(0, w.wall - l.wall) };
}
