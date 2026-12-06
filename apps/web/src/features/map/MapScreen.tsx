import { ChevronRight, LocateFixed, Loader, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAllReports, useIncidents, useResources, useTasks, type ResourceType } from '@/api';
import { cn } from '@/ui/cn';
import { hasLocationPermission, locate, useGeo, WARSAW_CENTER } from '@/ui/geolocation';
import { CATEGORY_ICONS } from '@/ui/icons';
import { useSettings } from '@/ui/settings';
import { SnapSheet } from '@/ui/Sheet';
import { formatAgo, useNow } from '@/ui/time';
import { useHeight } from '@/ui/useHeight';
import { AddressSearch } from './AddressSearch';
import { FilterBar } from './FilterBar';
import { FILTERS, type FilterKey } from './filters';
import { IncidentSheet } from './IncidentSheet';
import { MapView, type MapFocus } from './MapView';
import { distanceMeters, formatDistance, nearestResources, type LatLon } from './nearest';
import { NearestList } from './NearestList';
import { placeLabel, zoomFor, type Place } from './places';
import { problemPoints, type ProblemPoint } from './problems';
import { ResourceCard } from './ResourceCard';

type Filter = FilterKey | 'problems';

const PROBLEM_DOT: Record<ProblemPoint['state'], string> = {
  unverified: 'bg-unknown',
  probable: 'bg-queue',
  confirmed: 'bg-empty',
  resolved: 'bg-ok',
};

/**
 * Resident map (PLAN.md F2): water is selected by default and the view fits
 * "me + nearest working points", so water is found within seconds. Problems
 * reported by residents are on the map for everyone; the "Problems" chip
 * lists the nearest ones.
 */
export function MapScreen({ onSite = false }: { onSite?: boolean }) {
  const { t } = useTranslation();
  const resources = useResources();
  const incidents = useIncidents();
  const reports = useAllReports();
  const tasks = useTasks();
  const saver = useSettings((s) => s.batterySaver);
  const geoStatus = useGeo((s) => s.status);
  const position = useGeo((s) => s.position);
  const now = useNow();
  const [filter, setFilter] = useState<Filter>('water');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [problemId, setProblemId] = useState<string | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [expanded, setExpanded] = useState(false);
  // A searched address: the nearest lists are counted from there instead.
  const [searched, setSearched] = useState<Place | null>(null);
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

  const origin = searched ?? position ?? WARSAW_CENTER;
  const showProblems = filter === 'problems';
  const types = showProblems ? NO_TYPES : FILTERS[filter];
  const visible = useMemo(
    () => (resources ?? []).filter((r) => types.includes(r.type)),
    [resources, types],
  );
  const nearest = useMemo(
    () => nearestResources(visible, origin, types, 3),
    [visible, origin, types],
  );
  const problems = useMemo(
    () => problemPoints(incidents, reports, tasks),
    [incidents, reports, tasks],
  );
  const nearbyProblems = useMemo(
    () =>
      problems
        .filter((p) => p.state !== 'resolved')
        .map((p) => ({ point: p, distanceM: distanceMeters(origin, p) }))
        .sort((a, b) => Number(b.point.sos) - Number(a.point.sos) || a.distanceM - b.distanceM)
        .slice(0, 5),
    [problems, origin],
  );
  const selected = selectedId ? (resources ?? []).find((r) => r.id === selectedId) : undefined;
  const selectedProblem = problemId ? problems.find((p) => p.id === problemId) : undefined;

  // Refit only when the filter, the position fix or the data set changes,
  // not when someone updates a status.
  const ready = resources !== null && resources.length > 0;
  const searchKey = searched ? `${searched.lat},${searched.lon}` : 'none';
  const fitKey = `${filter}|${position?.at ?? 'none'}|${searchKey}|${ready ? 'ready' : 'loading'}`;
  const fit = useMemo(() => {
    if (!ready) return null;
    const targets: LatLon[] = showProblems
      ? nearbyProblems.slice(0, 3).map((n) => n.point)
      : nearest.map((n) => n.resource);
    const from = searched ?? position;
    return { key: fitKey, points: [...(from ? [from] : []), ...targets] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  function pick(id: string) {
    const r = resources?.find((x) => x.id === id);
    setProblemId(null);
    setSelectedId(id);
    setExpanded(false);
    if (r) setFocus({ lat: r.lat, lon: r.lon, zoom: 16, key: Date.now() });
  }

  function pickProblem(id: string) {
    const p = problems.find((x) => x.id === id);
    setSelectedId(null);
    setProblemId(id);
    setExpanded(false);
    if (p) setFocus({ lat: p.lat, lon: p.lon, zoom: 16, key: Date.now() });
  }

  async function onLocate() {
    const loc = await locate();
    if (loc) setFocus({ lat: loc.lat, lon: loc.lon, zoom: 15, key: Date.now() });
  }

  const baseTitle = showProblems
    ? t('problems.nearestTitle')
    : t('map.nearestTitle', { what: t(`filter.${filter}Nearest`) });
  const title = searched
    ? t('search.around', { title: baseTitle, place: placeLabel(searched) })
    : baseTitle;

  function onSearchPick(place: Place) {
    setSelectedId(null);
    setProblemId(null);
    // Centre on the address, as in a report and at HQ.
    setFocus({ lat: place.lat, lon: place.lon, zoom: zoomFor(place.kind), key: Date.now() });
    setExpanded(false);
    setSearched(place);
  }
  const denied = geoStatus === 'denied';

  return (
    <div className="absolute inset-0 overflow-hidden">
      <MapView
        resources={visible}
        selectedId={selectedId}
        onSelect={(id) => {
          setProblemId(null);
          setSelectedId(id);
        }}
        problems={problems}
        onSelectProblem={pickProblem}
        userLocation={position}
        focus={focus}
        marker={
          searched ? { lat: searched.lat, lon: searched.lon, label: placeLabel(searched) } : null
        }
        fit={fit}
        insets={{ top: topHeight, bottom: bottomHeight + 8 }}
        ariaLabel={t('map.ariaLabel')}
      />
      <div ref={topRef} className="pointer-events-none absolute inset-x-0 top-0">
        <div className="pointer-events-auto px-3 pt-2">
          <AddressSearch
            placeholder={t('search.placeholder')}
            origin={position}
            onPick={onSearchPick}
            onClear={() => {
              setSearched(null);
              // Back to "me + nearest points".
              setFocus(null);
            }}
          />
        </div>
        <div className="pointer-events-auto">
          <FilterBar<'problems'>
            value={filter}
            onChange={(f) => {
              setFilter(f);
              setSelectedId(null);
              setProblemId(null);
              setFocus(null);
              setExpanded(true);
            }}
            extra={[{ key: 'problems', label: t('filter.problems'), icon: TriangleAlert }]}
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
        {selectedProblem ? (
          <IncidentSheet
            key={selectedProblem.id}
            point={selectedProblem}
            now={now}
            onSite={onSite}
            distanceM={position ? distanceMeters(position, selectedProblem) : undefined}
            onClose={() => setProblemId(null)}
          />
        ) : selected ? (
          <ResourceCard
            key={selected.id}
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
              showProblems ? (
                <ProblemList
                  items={nearbyProblems}
                  limit={1}
                  title={title}
                  now={now}
                  onPick={pickProblem}
                />
              ) : (
                <NearestList
                  items={nearest}
                  now={now}
                  hasFix={!!position}
                  denied={denied}
                  onPick={pick}
                  title={title}
                  limit={1}
                />
              )
            }
          >
            {showProblems ? (
              <ProblemList
                items={nearbyProblems}
                limit={5}
                title={title}
                now={now}
                onPick={pickProblem}
              />
            ) : (
              <NearestList
                items={nearest}
                now={now}
                hasFix={!!position}
                denied={denied}
                onPick={pick}
                title={title}
              />
            )}
          </SnapSheet>
        )}
      </div>
    </div>
  );
}

const NO_TYPES: readonly ResourceType[] = [];

/** Nearest reported problems, SOS first (problems chip). */
function ProblemList({
  items,
  limit,
  title,
  now,
  onPick,
}: {
  items: { point: ProblemPoint; distanceM: number }[];
  limit: number;
  title: string;
  now: number;
  onPick: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <div>
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {items.length === 0 ? (
        <p className="py-3 text-[15px] text-muted">{t('problems.none')}</p>
      ) : (
        <ol className="divide-y divide-line">
          {items.slice(0, limit).map(({ point, distanceM }) => {
            const Icon = CATEGORY_ICONS[point.category];
            return (
              <li key={point.id}>
                <button
                  type="button"
                  onClick={() => onPick(point.id)}
                  className="flex min-h-touch w-full items-center gap-3 py-2 text-left"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-2">
                    <Icon aria-hidden size={20} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">
                      {point.sos ? t('problems.sosLabel') : t(`category.${point.category}`)}
                    </span>
                    <span className="flex items-center gap-1.5 text-sm text-muted">
                      <span
                        aria-hidden
                        className={cn('size-2 shrink-0 rounded-full', PROBLEM_DOT[point.state])}
                      />
                      <span className="truncate">
                        {t(`problems.state.${point.state}`)} ·{' '}
                        {formatAgo(point.lastSeen, now, i18n.language)}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 text-sm text-muted">
                    {formatDistance(distanceM, i18n.language)}
                  </span>
                  <ChevronRight aria-hidden size={18} className="shrink-0 text-muted" />
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
