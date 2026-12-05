/**
 * "Outdated" / "false alarm" votes on an incident (PLAN.md F6), stored as a
 * G-set of `<deviceId>:<kind>` on the incident, so votes never get lost and
 * each device counts once per kind.
 */

export type VoteKind = 'outdated' | 'false_alarm';

export const VOTES_FIELD = 'votes';

const KINDS = new Set<VoteKind>(['outdated', 'false_alarm']);

export function formatVote(deviceId: string, kind: VoteKind): string {
  return `${deviceId}:${kind}`;
}

/** `deviceId:kind` → parts; undefined for anything malformed. */
export function parseVote(vote: string): { deviceId: string; kind: VoteKind } | undefined {
  const at = vote.lastIndexOf(':');
  if (at <= 0) return undefined;
  const kind = vote.slice(at + 1) as VoteKind;
  return KINDS.has(kind) ? { deviceId: vote.slice(0, at), kind } : undefined;
}

/** Parsed votes of one incident, skipping malformed entries. */
export function incidentVotes(
  votes: readonly string[] | undefined,
): { deviceId: string; kind: VoteKind }[] {
  return (votes ?? []).map(parseVote).filter((v) => v !== undefined);
}
