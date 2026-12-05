import type { ReportCategory } from '@/api';

export type Severity = 1 | 2 | 3;

/** Report grid (PLAN.md F3) with the default severity of each category. */
export const GRID_CATEGORIES: ReadonlyArray<{ category: ReportCategory; severity: Severity }> = [
  { category: 'fire', severity: 3 },
  { category: 'flood', severity: 2 },
  { category: 'building_damage', severity: 2 },
  { category: 'blocked_road', severity: 1 },
  { category: 'no_water', severity: 1 },
  { category: 'no_power', severity: 1 },
  { category: 'other', severity: 1 },
];

export const NEED_CATEGORIES = ['need_water', 'need_meds'] as const;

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
