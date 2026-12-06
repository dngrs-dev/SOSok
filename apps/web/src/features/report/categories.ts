import type { ReportCategory } from '@/api';

export type Severity = 1 | 2 | 3;

/**
 * Event categories of the report grid (PLAN.md F3) with their default
 * severity, most common in a blackout or flood first.
 */
export const GRID_CATEGORIES: ReadonlyArray<{ category: ReportCategory; severity: Severity }> = [
  { category: 'fire', severity: 3 },
  { category: 'flood', severity: 2 },
  { category: 'no_power', severity: 1 },
  { category: 'no_water', severity: 1 },
  { category: 'blocked_road', severity: 1 },
  { category: 'building_damage', severity: 2 },
  { category: 'other', severity: 1 },
];

/** Personal needs: shown first in the same grid. */
export const NEED_CATEGORIES = ['need_water', 'need_meds'] as const;

/** Everything on the report screen under the SOS buttons, in display order. */
export const REPORT_GRID: readonly ReportCategory[] = [
  ...NEED_CATEGORIES,
  ...GRID_CATEGORIES.map((c) => c.category),
];

export function isNeedCategory(value: string | undefined) {
  return value === 'need_water' || value === 'need_meds';
}

export const SOS_CATEGORIES = ['sos_medical', 'sos_trapped'] as const;
export type SosCategory = (typeof SOS_CATEGORIES)[number];

export function defaultSeverity(category: ReportCategory): Severity {
  if ((SOS_CATEGORIES as readonly string[]).includes(category)) return 3;
  return GRID_CATEGORIES.find((c) => c.category === category)?.severity ?? 1;
}

export function isGridCategory(value: string | undefined): value is ReportCategory {
  return GRID_CATEGORIES.some((c) => c.category === value);
}

export const MAX_TEXT = 140;
