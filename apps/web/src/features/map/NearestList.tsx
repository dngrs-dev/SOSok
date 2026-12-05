import { ArrowUp, LocateFixed, Loader } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { GeoStatus } from '@/ui/geolocation';
import { RESOURCE_ICONS } from '@/ui/icons';
import { StatusBadge } from '@/ui/StatusBadge';
import { statusConfidence } from './ageing';
import { resourceName } from './labels';
import { compassPoint, formatDistance, type NearestResult } from './nearest';

/** "Nearest" panel (PLAN.md F2): 3 nearest working points, distance and direction. */
export function NearestList({
  items,
  now,
  geoStatus,
  hasFix,
  onLocate,
  onPick,
  filterLabel,
}: {
  items: NearestResult[];
  now: number;
  geoStatus: GeoStatus;
  hasFix: boolean;
  onLocate: () => void;
  onPick: (id: string) => void;
  filterLabel: string;
}) {
  const { t, i18n } = useTranslation();
  const locating = geoStatus === 'locating';
  return (
    <section
      aria-labelledby="nearest-title"
      className="rounded-3xl border-2 border-line bg-surface p-2 shadow-2xl"
    >
      <div className="mb-1 flex items-center gap-2 pl-2">
        <h2 id="nearest-title" className="min-w-0 flex-1 truncate text-xl font-bold">
          {t('map.nearestTitle', { what: filterLabel })}
        </h2>
        <button
          type="button"
          onClick={onLocate}
          disabled={locating}
          className="flex min-h-12 shrink-0 items-center gap-2 rounded-2xl border-2 border-info px-3 font-bold"
        >
          {locating ? (
            <Loader aria-hidden size={22} className="animate-spin" />
          ) : (
            <LocateFixed aria-hidden size={22} />
          )}
          <span>{locating ? t('map.locating') : t('map.locate')}</span>
        </button>
      </div>
      {!hasFix && (
        <p className="mb-1 px-2 text-base text-muted">
          {geoStatus === 'denied' ? t('map.locationDenied') : t('map.fromCityCenter')}
        </p>
      )}
      {items.length === 0 ? (
        <p className="p-2 text-lg">{t('map.nothingNearby')}</p>
      ) : (
        <ol className="flex flex-col gap-1">
          {items.map(({ resource, distanceM, bearingDeg }) => {
            const Icon = RESOURCE_ICONS[resource.type];
            const { uncertain } = statusConfidence(resource, now);
            return (
              <li key={resource.id}>
                <button
                  type="button"
                  onClick={() => onPick(resource.id)}
                  className="flex min-h-touch w-full items-center gap-2 rounded-2xl bg-surface-2 px-2 py-1.5 text-left"
                >
                  <Icon aria-hidden size={26} className="shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-bold">
                        {resourceName(resource, t)}
                      </span>
                      <span className="shrink-0">
                        <StatusBadge status={resource.status} uncertain={uncertain} compact />
                      </span>
                    </span>
                    <span className="flex items-center gap-1 text-base">
                      <ArrowUp
                        aria-hidden
                        size={18}
                        strokeWidth={3}
                        className="shrink-0"
                        style={{ transform: `rotate(${Math.round(bearingDeg)}deg)` }}
                      />
                      <span className="truncate">
                        <strong>{formatDistance(distanceM, i18n.language)}</strong>{' '}
                        {t(`direction.${compassPoint(bearingDeg)}`)}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
