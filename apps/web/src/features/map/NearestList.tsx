import { ArrowUp, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RESOURCE_ICONS } from '@/ui/icons';
import { StatusBadge } from '@/ui/StatusBadge';
import { statusConfidence } from './ageing';
import { resourceName } from './labels';
import { compassPoint, formatDistance, type NearestResult } from './nearest';

/** One nearest point: icon, name, "850 m north-west", status. */
export function NearestRow({
  item,
  now,
  onPick,
}: {
  item: NearestResult;
  now: number;
  onPick: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { resource, distanceM, bearingDeg } = item;
  const Icon = RESOURCE_ICONS[resource.type];
  const { uncertain } = statusConfidence(resource, now);
  return (
    <button
      type="button"
      onClick={() => onPick(resource.id)}
      className="flex min-h-touch w-full items-center gap-3 py-2 text-left"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-2">
        <Icon aria-hidden size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold">
          {resourceName(resource, t)}
        </span>
        <span className="flex items-center gap-1 text-sm text-muted">
          <ArrowUp
            aria-hidden
            size={14}
            strokeWidth={2.5}
            className="shrink-0"
            style={{ transform: `rotate(${Math.round(bearingDeg)}deg)` }}
          />
          <span className="truncate">
            {formatDistance(distanceM, i18n.language)} {t(`direction.${compassPoint(bearingDeg)}`)}
          </span>
        </span>
      </span>
      <StatusBadge status={resource.status} uncertain={uncertain} compact />
      <ChevronRight aria-hidden size={18} className="shrink-0 text-muted" />
    </button>
  );
}

/**
 * The "Nearest" sheet (PLAN.md F2): the closest point first; the expanded
 * sheet lists the 3 nearest points that are not known to be empty or closed.
 */
export function NearestList({
  items,
  now,
  hasFix,
  denied,
  onPick,
  title,
  limit,
}: {
  items: NearestResult[];
  now: number;
  hasFix: boolean;
  denied: boolean;
  onPick: (id: string) => void;
  title: string;
  limit?: number;
}) {
  const { t } = useTranslation();
  const shown = limit ? items.slice(0, limit) : items;
  return (
    <div>
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {!hasFix && (
        <p className="text-sm text-muted">
          {denied ? t('map.locationDenied') : t('map.fromCityCenter')}
        </p>
      )}
      {shown.length === 0 ? (
        <p className="py-3 text-[15px] text-muted">{t('map.nothingNearby')}</p>
      ) : (
        <ol className="divide-y divide-line">
          {shown.map((item) => (
            <li key={item.resource.id}>
              <NearestRow item={item} now={now} onPick={onPick} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
