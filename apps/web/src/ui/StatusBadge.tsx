import { useTranslation } from 'react-i18next';
import type { ResourceStatus } from '@/api';
import { cn } from './cn';
import { STATUS_ICONS } from './icons';

const COLORS: Record<ResourceStatus, string> = {
  ok: 'bg-ok',
  queue: 'bg-queue',
  empty: 'bg-empty',
  closed: 'bg-empty',
  unknown: 'bg-unknown',
};

/**
 * Status pill: colour + icon + plain word, black text on every fill (>= 7:1).
 * An aged-out status is grey and says so ("probably works").
 */
export function StatusBadge({
  status,
  uncertain,
  large,
  compact,
}: {
  status: ResourceStatus;
  uncertain?: boolean;
  large?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const Icon = STATUS_ICONS[status];
  const aged = uncertain && status !== 'unknown';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap text-black',
        large ? 'px-3 py-1 text-[15px]' : compact ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-0.5 text-sm',
        aged ? 'bg-unknown' : COLORS[status],
      )}
    >
      <Icon aria-hidden size={large ? 18 : 14} strokeWidth={2.5} />
      {aged ? t(`statusAged.${status}`) : t(`status.${status}`)}
    </span>
  );
}
