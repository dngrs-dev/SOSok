import type { TFunction } from 'i18next';
import type { Resource } from '@/api';

/** Name from OSM, or the type label when the point has no name. */
export function resourceName(r: Pick<Resource, 'name' | 'type'>, t: TFunction): string {
  return r.name || t(`resourceType.${r.type}`);
}
