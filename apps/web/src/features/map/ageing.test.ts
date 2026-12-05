import { describe, expect, it } from 'vitest';
import { STATUS_HALF_LIFE_MS, statusConfidence } from './ageing';

const now = 1_800_000_000_000;

describe('statusConfidence', () => {
  it('is fully confident right after confirmation', () => {
    const c = statusConfidence(
      { type: 'water', status: 'ok', statusConfirmedAt: now, confirmations: ['a'] },
      now,
    );
    expect(c.confidence).toBe(1);
    expect(c.uncertain).toBe(false);
  });

  it('halves after one half-life and becomes uncertain after it', () => {
    const half = STATUS_HALF_LIFE_MS.water;
    const at = statusConfidence(
      { type: 'water', status: 'ok', statusConfirmedAt: now - half, confirmations: ['a'] },
      now,
    );
    expect(at.confidence).toBeCloseTo(0.5);
    const later = statusConfidence(
      { type: 'water', status: 'ok', statusConfirmedAt: now - half - 60_000, confirmations: ['a'] },
      now,
    );
    expect(later.uncertain).toBe(true);
  });

  it('decays slower with more confirmations', () => {
    const r = { type: 'water' as const, status: 'ok' as const, statusConfirmedAt: now - 3_600_000 };
    const one = statusConfidence({ ...r, confirmations: ['a'] }, now);
    const three = statusConfidence({ ...r, confirmations: ['a', 'b', 'c'] }, now);
    expect(three.confidence).toBeGreaterThan(one.confidence);
  });

  it('treats unknown status as uncertain', () => {
    const c = statusConfidence(
      { type: 'meds', status: 'unknown', statusConfirmedAt: 0, confirmations: [] },
      now,
    );
    expect(c).toMatchObject({ confidence: 0, uncertain: true });
  });

  it('decays slower for hospitals than for water', () => {
    const base = {
      status: 'ok' as const,
      statusConfirmedAt: now - 4 * 3_600_000,
      confirmations: ['a'],
    };
    expect(statusConfidence({ ...base, type: 'hospital' }, now).confidence).toBeGreaterThan(
      statusConfidence({ ...base, type: 'water' }, now).confidence,
    );
  });
});

describe('on-site volunteer confirmation', () => {
  it('keeps a status trustworthy twice as long', () => {
    const base = {
      type: 'water' as const,
      status: 'ok' as const,
      statusConfirmedAt: now - 3 * 3_600_000,
    };
    const resident = statusConfidence({ ...base, confirmations: ['dev-a'] }, now);
    const volunteer = statusConfidence({ ...base, confirmations: ['volunteer:vol-1'] }, now);
    expect(resident.uncertain).toBe(true);
    expect(volunteer.onSite).toBe(true);
    expect(volunteer.uncertain).toBe(false);
  });
});
