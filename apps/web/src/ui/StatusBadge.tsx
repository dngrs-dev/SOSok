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

/** Status pill: colour + icon + label, black text for contrast on every fill. */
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
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full font-bold text-black',
        large ? 'px-4 py-2 text-lg' : compact ? 'px-2 py-0.5 text-base' : 'px-3 py-1 text-base',
        uncertain && status !== 'unknown' ? 'bg-unknown' : COLORS[status],
      )}
    >
      <Icon aria-hidden size={large ? 22 : compact ? 16 : 18} strokeWidth={2.5} />
      {t(`status.${status}`)}
      {uncertain && status !== 'unknown' && <span aria-hidden>?</span>}
    </span>
  );
}
