import type { ResourceType } from '@/api';

export type FilterKey = 'water' | 'power' | 'meds' | 'shelter';

/** Large filter buttons (PLAN.md F2) and the resource types each one shows. */
export const FILTERS: Record<FilterKey, ResourceType[]> = {
  water: ['water'],
  power: ['power', 'charging'],
  meds: ['meds', 'hospital'],
  shelter: ['shelter'],
};

export const FILTER_KEYS = Object.keys(FILTERS) as FilterKey[];
