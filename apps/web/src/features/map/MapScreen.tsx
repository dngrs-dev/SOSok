import { LocateFixed, Loader } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useResources } from '@/api';
import { hasLocationPermission, locate, useGeo, WARSAW_CENTER } from '@/ui/geolocation';
import { useSettings } from '@/ui/settings';
import { SnapSheet } from '@/ui/Sheet';
import { useNow } from '@/ui/time';
import { useHeight } from '@/ui/useHeight';
import { FilterBar } from './FilterBar';
import { FILTERS, type FilterKey } from './filters';
import { MapView, type MapFocus } from './MapView';
import { distanceMeters, nearestResources } from './nearest';
import { NearestList } from './NearestList';
import { ResourceCard } from './ResourceCard';

/**
 * Resident map (PLAN.md F2): water is selected by default and the view fits
 * "me + nearest working points", so water is found within seconds.
 */
export function MapScreen({ onSite = false }: { onSite?: boolean }) {
  const { t } = useTranslation();
  const resources = useResources();
  const saver = useSettings((s) => s.batterySaver);
  const geoStatus = useGeo((s) => s.status);
  const position = useGeo((s) => s.position);
  const now = useNow();
  const [filter, setFilter] = useState<FilterKey>('water');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [topRef, topHeight] = useHeight<HTMLDivElement>();
  const [bottomRef, bottomHeight] = useHeight<HTMLDivElement>();

  // GPS on demand: only ask automatically when permission was already given
  // and battery saver is off.
  useEffect(() => {
    if (saver) return;
    void hasLocationPermission().then((granted) => {
      if (granted) void locate();
    });
  }, [saver]);

  const origin = position ?? WARSAW_CENTER;
  const types = FILTERS[filter];
  const visible = useMemo(
    () => (resources ?? []).filter((r) => types.includes(r.type)),
    [resources, types],
  );
  const nearest = useMemo(
    () => nearestResources(visible, origin, types, 3),
    [visible, origin, types],
  );
  const selected = selectedId ? (resources ?? []).find((r) => r.id === selectedId) : undefined;

  // Refit only when the filter, the position fix or the data set changes,
  // not when someone updates a status.
  const ready = resources !== null && resources.length > 0;
  const fitKey = `${filter}|${position?.at ?? 'none'}|${ready ? 'ready' : 'loading'}`;
  const fit = useMemo(
    () =>
      ready
        ? {
            key: fitKey,
            points: [...(position ? [position] : []), ...nearest.map((n) => n.resource)],
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fitKey],
  );

  function pick(id: string) {
    const r = resources?.find((x) => x.id === id);
    setSelectedId(id);
    setExpanded(false);
    if (r) setFocus({ lat: r.lat, lon: r.lon, zoom: 16, key: Date.now() });
  }

  async function onLocate() {
    const loc = await locate();
    if (loc) setFocus({ lat: loc.lat, lon: loc.lon, zoom: 15, key: Date.now() });
  }

  const title = t('map.nearestTitle', { what: t(`filter.${filter}Nearest`) });
  const denied = geoStatus === 'denied';

  return (
    <div className="absolute inset-0 overflow-hidden">
      <MapView
        resources={visible}
        selectedId={selectedId}
        onSelect={setSelectedId}
        userLocation={position}
        focus={focus}
        fit={fit}
        insets={{ top: topHeight, bottom: bottomHeight }}
        ariaLabel={t('map.ariaLabel')}
      />
      <div ref={topRef} className="pointer-events-none absolute inset-x-0 top-0">
        <div className="pointer-events-auto">
          <FilterBar
            value={filter}
            onChange={(f) => {
              setFilter(f);
              setSelectedId(null);
            }}
          />
        </div>
      </div>

      {resources === null && (
        <p className="absolute inset-x-0 top-16 mx-auto w-fit rounded-full bg-surface px-4 py-2 text-sm shadow">
          {t('common.loading')}
        </p>
      )}

      <div ref={bottomRef} className="absolute inset-x-0 bottom-0">
        <button
          type="button"
          onClick={() => void onLocate()}
          disabled={geoStatus === 'locating'}
          aria-label={t('map.locate')}
          className="absolute -top-14 right-3 flex size-11 items-center justify-center rounded-full bg-surface text-accent-fg shadow-lg"
        >
          {geoStatus === 'locating' ? (
            <Loader aria-hidden size={20} className="animate-spin" />
          ) : (
            <LocateFixed aria-hidden size={20} />
          )}
        </button>
        {selected ? (
          <ResourceCard
            resource={selected}
            now={now}
            onSite={onSite}
            distanceM={position ? distanceMeters(position, selected) : undefined}
            onClose={() => setSelectedId(null)}
          />
        ) : (
          <SnapSheet
            label={title}
            expanded={expanded}
            onExpandedChange={setExpanded}
            className="!static"
            peek={
              <NearestList
                items={nearest}
                now={now}
                hasFix={!!position}
                denied={denied}
                onPick={pick}
                title={title}
                limit={1}
              />
            }
          >
            <NearestList
              items={nearest}
              now={now}
              hasFix={!!position}
              denied={denied}
              onPick={pick}
              title={title}
            />
          </SnapSheet>
        )}
      </div>
    </div>
  );
}
