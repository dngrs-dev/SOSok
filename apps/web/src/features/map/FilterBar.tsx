import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/cn';
import { RESOURCE_ICONS } from '@/ui/icons';
import { FILTER_KEYS, FILTERS, type FilterKey } from './filters';

export function FilterBar({
  value,
  onChange,
}: {
  value: FilterKey;
  onChange: (f: FilterKey) => void;
}) {
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={t('map.filtersLabel')} className="grid grid-cols-4 gap-2">
      {FILTER_KEYS.map((key) => {
        const Icon = RESOURCE_ICONS[FILTERS[key][0]!];
        const active = key === value;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(key)}
            className={cn(
              'flex min-h-touch flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-1 py-1.5',
              'text-base font-bold shadow-lg',
              active ? 'border-accent bg-accent text-on-accent' : 'border-line bg-surface text-fg',
            )}
          >
            <Icon aria-hidden size={24} strokeWidth={2.5} />
            <span className="leading-tight">{t(`filter.${key}`)}</span>
          </button>
        );
      })}
    </div>
  );
}
