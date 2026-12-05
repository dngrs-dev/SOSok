import { isVolunteerConfirmation, type Resource, type ResourceType } from '@sosok/shared';

const HOUR = 3_600_000;

/**
 * How long a confirmed status stays trustworthy, per resource type.
 * A water point queue changes fast; a hospital rarely changes.
 */
export const STATUS_HALF_LIFE_MS: Record<ResourceType, number> = {
  water: 2 * HOUR,
  food: 2 * HOUR,
  power: 2 * HOUR,
  charging: 2 * HOUR,
  meds: 6 * HOUR,
  shelter: 6 * HOUR,
  hospital: 12 * HOUR,
};

/** Below this confidence the status is shown as uncertain. */
export const UNCERTAIN_BELOW = 0.5;

export interface StatusConfidence {
  /** 0..1, halves every half-life since the last confirmation. */
  confidence: number;
  uncertain: boolean;
  ageMs: number;
}

/**
 * Status "ageing" (PLAN.md F2): confidence in a resource status decays
 * exponentially since it was last confirmed. Several independent
 * confirmations slow the decay down a little (up to 2x the half-life); a
 * volunteer confirming on site (PLAN.md F8) doubles it again.
 */
export function statusConfidence(
  resource: Pick<Resource, 'type' | 'status' | 'statusConfirmedAt' | 'confirmations'>,
  now: number,
): StatusConfidence & { onSite: boolean } {
  const onSite = resource.confirmations.some(isVolunteerConfirmation);
  if (resource.status === 'unknown' || resource.statusConfirmedAt <= 0) {
    return { confidence: 0, uncertain: true, ageMs: Number.POSITIVE_INFINITY, onSite: false };
  }
  const ageMs = Math.max(0, now - resource.statusConfirmedAt);
  const extra = Math.min(Math.max(resource.confirmations.length - 1, 0), 4) * 0.25;
  const halfLife = STATUS_HALF_LIFE_MS[resource.type] * (1 + extra) * (onSite ? 2 : 1);
  const confidence = Math.pow(0.5, ageMs / halfLife);
  return { confidence, uncertain: confidence < UNCERTAIN_BELOW, ageMs, onSite };
}
