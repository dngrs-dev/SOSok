import type { LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/cn';
import { RESOURCE_ICONS } from '@/ui/icons';
import { FILTER_KEYS, FILTERS, type FilterKey } from './filters';

export interface ExtraChip<K extends string> {
  key: K;
  label: string;
  icon: LucideIcon;
}

/** Filter chips over the map (PLAN.md F2: water, power, meds, shelter). */
export function FilterBar<K extends string = never>({
  value,
  onChange,
  extra = [],
}: {
  value: FilterKey | K;
  onChange: (f: FilterKey | K) => void;
  extra?: ExtraChip<K>[];
}) {
  const { t } = useTranslation();
  const chips: Array<{ key: FilterKey | K; label: string; icon: LucideIcon }> = [
    ...FILTER_KEYS.map((key) => ({
      key,
      label: t(`filter.${key}`),
      icon: RESOURCE_ICONS[FILTERS[key][0]!],
    })),
    ...extra,
  ];
  return (
    <div
      role="radiogroup"
      aria-label={t('map.filtersLabel')}
      className="flex gap-2 overflow-x-auto px-3 py-2 [scrollbar-width:none]"
    >
      {chips.map(({ key, label, icon: Icon }) => {
        const active = key === value;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(key)}
            className={cn(
              'flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium shadow-md',
              active ? 'bg-accent text-on-accent' : 'bg-surface text-fg',
            )}
          >
            <Icon aria-hidden size={16} strokeWidth={2.2} />
            {label}
          </button>
        );
      })}
    </div>
  );
}
