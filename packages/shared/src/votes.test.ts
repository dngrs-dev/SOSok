import { describe, expect, it } from 'vitest';
import { HlcClock } from './hlc.js';
import { materialize } from './merge.js';
import { incidentVoteOp, type OpContext } from './ops.js';
import { projectIncident } from './project.js';
import type { Incident, Report } from './types.js';
import { validateOp } from './validate.js';
import { verificationSignals } from './verification/signals.js';
import { verifyIncidents } from './verification/index.js';
import { formatVote, incidentVotes, parseVote } from './votes.js';

const T = 1_764_940_800_000;
function ctx(deviceId: string): OpContext {
  const clock = new HlcClock(deviceId, undefined, () => T);
  let n = 0;
  return { deviceId, nextHlc: () => clock.next(), newId: () => `${deviceId}-${++n}` };
}

describe('votes', () => {
  it('formats and parses votes', () => {
    expect(parseVote(formatVote('dev:with:colons', 'false_alarm'))).toEqual({
      deviceId: 'dev:with:colons',
      kind: 'false_alarm',
    });
    expect(parseVote('dev-a:maybe')).toBeUndefined();
    expect(incidentVotes(['x:outdated', 'bad'])).toEqual([{ deviceId: 'x', kind: 'outdated' }]);
  });

  it('is a valid op only for the voter itself and merges as a G-set', () => {
    const vote = incidentVoteOp(ctx('vol-1'), 'inc-1', 'outdated');
    expect(validateOp(vote)).toBeNull();
    expect(validateOp({ ...vote, value: 'someone-else:outdated' })).toBe(
      "a vote must be the voter's own",
    );
    const again = incidentVoteOp(ctx('vol-1'), 'inc-1', 'outdated');
    const other = incidentVoteOp(ctx('vol-2'), 'inc-1', 'false_alarm');
    const rec = materialize([vote, again, other]).get('incident/inc-1')!;
    const base: Incident = {
      id: 'inc-1',
      category: 'fire',
      reportIds: ['r1'],
      lat: 52.2,
      lon: 21,
      credibility: 0.6,
      status: 'probable',
      priority: 1,
      firstSeen: T,
      lastSeen: T,
    };
    expect(projectIncident(rec, base)?.votes).toEqual(['vol-1:outdated', 'vol-2:false_alarm']);
  });
});

describe('votes and author position in scoring (PLAN.md F6)', () => {
  const report = (id: string, deviceId: string, extra: Partial<Report> = {}): Report => ({
    id,
    deviceId,
    category: 'blocked_road',
    severity: 1,
    lat: 52.2,
    lon: 21,
    createdHlc: `${String(T).padStart(15, '0')}:00000:${deviceId}`,
    channel: 'net',
    ...extra,
  });

  it('lowers credibility for false-alarm votes and far-away authors', () => {
    const reports = [report('r1', 'a'), report('r2', 'b')];
    const plain = verifyIncidents({ reports, now: T });
    const incident = { ...plain.incidents[0]!, votes: ['v1:false_alarm', 'v2:false_alarm'] };
    const signals = verificationSignals({ reports, incidents: [incident], tasks: [] });
    const voted = verifyIncidents({ reports, now: T, previousIncidents: [incident], ...signals });
    expect(voted.incidents[0]!.credibility).toBeLessThan(plain.incidents[0]!.credibility);
    expect(voted.breakdowns.get(incident.id)!.votes).toBeLessThan(0);

    const far = [report('r1', 'a', { authorLat: 52.3, authorLon: 21 }), report('r2', 'b')];
    const farSignals = verificationSignals({ reports: far, incidents: [], tasks: [] });
    expect(farSignals.authorLocations.get('r1')).toEqual({ lat: 52.3, lon: 21 });
    const scored = verifyIncidents({ reports: far, now: T, ...farSignals });
    expect(scored.breakdowns.get(scored.incidents[0]!.id)!.proximity).toBeLessThan(0);
  });
});
