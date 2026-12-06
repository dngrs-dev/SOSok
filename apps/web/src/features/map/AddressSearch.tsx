import { House, Landmark, Loader, MapPinned, Search, Signpost, WifiOff, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/cn';
import { distanceMeters, formatDistance, type LatLon } from './nearest';
import {
  geocodeOnline,
  loadPlaces,
  parseQuery,
  placeLabel,
  searchPlaces,
  type IndexedPlace,
  type Place,
  type PlaceKind,
} from './places';

const ICONS: Record<PlaceKind, typeof House> = {
  address: House,
  street: Signpost,
  area: MapPinned,
  poi: Landmark,
};

const MAX_RESULTS = 6;
const ONLINE_DELAY_MS = 400;

export interface AddressSearchProps {
  onPick(place: Place): void;
  /** The ✕ button: the field was cleared. */
  onClear?(): void;
  /** Ranks same-named streets by distance and shows how far each is. */
  origin?: LatLon | null;
  placeholder: string;
  /** floating: over a map; inline: inside a form. */
  variant?: 'floating' | 'inline';
  className?: string;
}

/**
 * Address search (ARIA combobox). Streets, neighbourhoods and known places
 * are found offline from `places.json`; with a house number and a network
 * the server adds the exact address.
 */
export function AddressSearch({
  onPick,
  onClear,
  origin,
  placeholder,
  variant = 'floating',
  className,
}: AddressSearchProps) {
  const { t, i18n } = useTranslation();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState<IndexedPlace[] | null>(null);
  // Server answers, kept with the query they answer.
  const [answer, setAnswer] = useState<{ query: string; results: Place[] }>({
    query: '',
    results: [],
  });
  const [lookingUp, setLookingUp] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState(false);

  const parsed = parseQuery(query);
  const local = useMemo(
    () => (index ? searchPlaces(index, query, origin, MAX_RESULTS) : []),
    [index, query, origin],
  );
  const wantsOnline = query.trim().length >= 3 && (Boolean(parsed.number) || local.length === 0);
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;

  useEffect(() => {
    if (!wantsOnline || offline) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      setLookingUp(true);
      geocodeOnline(query, abort.signal)
        .then((results) => setAnswer({ query, results }))
        .catch(() => undefined)
        .finally(() => setLookingUp(false));
    }, ONLINE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
      setLookingUp(false);
    };
  }, [query, wantsOnline, offline]);

  const online = useMemo(() => (answer.query === query ? answer.results : []), [answer, query]);
  const results = useMemo(() => {
    const seen = new Set<string>();
    const merged: Place[] = [];
    // An exact house from the server replaces "street centre + number".
    const houses = new Set(online.filter((p) => p.kind === 'address').map((p) => p.name));
    for (const p of [...online, ...local]) {
      if (p.kind === 'street' && p.number && houses.has(p.name)) continue;
      const key = `${placeLabel(p)}|${p.area}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(p);
    }
    return merged.slice(0, MAX_RESULTS);
  }, [online, local]);

  function ensureIndex() {
    if (index) return;
    loadPlaces()
      .then((loaded) => {
        setIndex(loaded);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }

  function pick(place: Place) {
    setQuery(placeLabel(place));
    setOpen(false);
    input.current?.blur();
    onPick(place);
  }

  function clear() {
    setQuery('');
    setOpen(false);
    onClear?.();
    input.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && results.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % results.length);
    } else if (event.key === 'ArrowUp' && results.length > 0) {
      event.preventDefault();
      setActive((a) => (a - 1 + results.length) % results.length);
    } else if (event.key === 'Enter' && open && results[active]) {
      event.preventDefault();
      pick(results[active]);
    } else if (event.key === 'Escape') {
      if (open) setOpen(false);
      else if (query) clear();
    }
  }

  const showList = open && query.trim().length >= 2;
  const numberNote = Boolean(parsed.number) && offline && local.some((p) => p.kind === 'street');
  const empty = showList && results.length === 0 && !lookingUp && index !== null;
  const optionId = (i: number) => `${listId}-o${i}`;

  return (
    <div className={cn('relative', className)}>
      <div
        className={cn(
          'flex items-center gap-2 px-3 text-fg',
          variant === 'floating'
            ? 'h-11 rounded-full bg-surface shadow-md'
            : 'min-h-touch rounded-xl bg-surface-2',
        )}
      >
        <Search aria-hidden size={18} className="shrink-0 text-muted" />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label={placeholder}
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? optionId(active) : undefined}
          autoComplete="off"
          enterKeyHint="search"
          placeholder={placeholder}
          value={query}
          onFocus={() => {
            ensureIndex();
            setOpen(true);
          }}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
        />
        {lookingUp && <Loader aria-hidden size={16} className="shrink-0 animate-spin text-muted" />}
        {query && (
          <button
            type="button"
            onClick={clear}
            aria-label={t('search.clear')}
            className="-mr-1 flex size-9 shrink-0 items-center justify-center rounded-full text-muted active:bg-surface-2"
          >
            <X aria-hidden size={18} />
          </button>
        )}
      </div>

      <div
        className={cn(
          'absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-2xl bg-surface shadow-lg',
          !showList && 'hidden',
        )}
      >
        <ul
          id={listId}
          role="listbox"
          aria-label={t('search.results')}
          className="max-h-[50vh] overflow-y-auto"
        >
          {results.map((place, i) => {
            const Icon = ICONS[place.kind];
            const far = origin ? formatDistance(distanceMeters(origin, place), i18n.language) : '';
            const detail = [place.area || t(`search.kind.${place.kind}`), far].filter(Boolean);
            return (
              <li
                key={`${placeLabel(place)}|${place.area}|${place.lat}`}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                // Keep the focus in the field until the click lands.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(place)}
                className={cn(
                  'flex min-h-touch cursor-pointer items-center gap-3 border-b border-line px-4 py-2 last:border-0',
                  i === active && 'bg-surface-2',
                )}
              >
                <Icon aria-hidden size={18} className="shrink-0 text-accent-fg" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">
                    {placeLabel(place)}
                  </span>
                  <span className="block truncate text-xs text-muted">{detail.join(' · ')}</span>
                </span>
              </li>
            );
          })}
        </ul>
        {numberNote && (
          <p className="flex items-start gap-2 px-4 py-3 text-xs text-muted">
            <WifiOff aria-hidden size={14} className="mt-0.5 shrink-0" />
            {t('search.numberOffline')}
          </p>
        )}
        {empty && (
          <p role="status" className="px-4 py-3 text-sm text-muted">
            {failed ? t('search.unavailable') : t('search.none')}
          </p>
        )}
      </div>
    </div>
  );
}
