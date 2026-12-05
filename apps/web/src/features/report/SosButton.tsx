import { useTranslation } from 'react-i18next';
import { CATEGORY_ICONS } from '@/ui/icons';
import type { SosCategory } from './categories';
import { useLongPress } from './useLongPress';

/** SOS by 2-second long press (PLAN.md F3), with a visible fill as progress. */
export function SosButton({
  category,
  onTrigger,
  disabled,
}: {
  category: SosCategory;
  onTrigger: (c: SosCategory) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const { progress, handlers } = useLongPress(() => onTrigger(category));
  const Icon = CATEGORY_ICONS[category];
  return (
    <button
      type="button"
      disabled={disabled}
      {...handlers}
      aria-label={`${t(`category.${category}`)}. ${t('report.sosHoldHint')}`}
      aria-describedby="sos-hint"
      className="relative flex min-h-24 select-none flex-col items-center justify-center gap-1 overflow-hidden rounded-3xl border-4 border-danger-strong bg-danger-strong px-2 py-3 text-xl font-black text-on-danger [-webkit-touch-callout:none] [touch-action:none]"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 bg-black/45"
        style={{ width: `${progress * 100}%` }}
      />
      <Icon aria-hidden size={36} strokeWidth={2.5} className="relative" />
      <span className="relative leading-tight">{t(`category.${category}`)}</span>
      <span className="relative sr-only" aria-live="assertive">
        {progress > 0 && progress < 1 ? t('report.sosHolding') : ''}
      </span>
    </button>
  );
}
