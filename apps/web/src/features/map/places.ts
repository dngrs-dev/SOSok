/**
 * Address search (offline first). `places.json` holds every named street,
 * neighbourhood and known place in Warsaw (built by `pnpm build-places`), so
 * a street is found with no network. House numbers come from the server
 * (`/api/geocode`) when the phone is online.
 */
import { apiUrl } from '@/data/apiUrl';
import { distanceMeters, type LatLon } from './nearest';

export const PLACES_URL = `${import.meta.env.BASE_URL}data/places.json`;

/** street: a named street; area: a neighbourhood; poi: a known place; address: a house. */
export type PlaceKind = 'street' | 'area' | 'poi' | 'address';

/** Row of places.json: [name, lat, lon, kind, neighbourhood]. */
export type PlaceRow = [string, number, number, Exclude<PlaceKind, 'address'>, string];

export interface Place extends LatLon {
  name: string;
  kind: PlaceKind;
  /** Neighbourhood or district, shown under the name. */
  area: string;
  /** House number typed by the user (offline: the street is shown instead). */
  number?: string;
}

export interface IndexedPlace {
  row: PlaceRow;
  norm: string;
  words: string[];
}

/** Lower case, no Polish diacritics, letters and digits only. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Street-type words people type but the index does not need. */
const PREFIX = /^(ul|ulica|al|aleja|aleje|pl|plac|os|osiedle|rondo)\.?\s+/;
const NUMBER = /^(.*?)[\s,]+(\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?)$/;

/** "ul. Czerniakowska 12a" → { text: "czerniakowska", number: "12a" }. */
export function parseQuery(query: string): { text: string; number?: string } {
  const raw = query.trim().toLowerCase();
  const match = NUMBER.exec(raw);
  const street = match ? match[1]! : raw;
  const number = match ? match[2]!.replace(/\s+/g, '') : undefined;
  const text = normalize(street.replace(PREFIX, ''));
  return number && text ? { text, number } : { text: normalize(raw.replace(PREFIX, '')) };
}

export function indexPlaces(rows: readonly PlaceRow[]): IndexedPlace[] {
  return rows.map((row) => {
    const norm = normalize(row[0]);
    return { row, norm, words: norm.split(' ') };
  });
}

const KIND_ORDER: Record<PlaceKind, number> = { address: 0, street: 1, area: 2, poi: 3 };

/** 0: the name starts with the query; 1: every word matches a word start; 2: contains it. */
function matchScore(place: IndexedPlace, text: string, tokens: string[]): number | undefined {
  if (place.norm.startsWith(text)) return 0;
  if (tokens.every((t) => place.words.some((w) => w.startsWith(t)))) return 1;
  if (place.norm.includes(text)) return 2;
  return undefined;
}

/**
 * Best matches for what the user typed: name starts first, then word starts,
 * then anything containing it; ties go to what is closer to `origin`. With a
 * house number, streets come first and carry the number.
 */
export function searchPlaces(
  index: readonly IndexedPlace[],
  query: string,
  origin?: LatLon | null,
  limit = 6,
): Place[] {
  const { text, number } = parseQuery(query);
  if (text.length < 2) return [];
  const tokens = text.split(' ');
  const hits: Array<{ place: Place; score: number; distance: number }> = [];
  for (const entry of index) {
    const score = matchScore(entry, text, tokens);
    if (score === undefined) continue;
    const [name, lat, lon, kind, area] = entry.row;
    const place: Place = {
      name,
      lat,
      lon,
      kind,
      area,
      ...(number && kind === 'street' ? { number } : {}),
    };
    hits.push({ place, score, distance: origin ? distanceMeters(origin, place) : 0 });
  }
  hits.sort(
    (a, b) =>
      a.score - b.score ||
      (number ? KIND_ORDER[a.place.kind] - KIND_ORDER[b.place.kind] : 0) ||
      a.distance - b.distance ||
      a.place.name.length - b.place.name.length,
  );
  return hits.slice(0, limit).map((h) => h.place);
}

/** How close the map zooms for a result. */
export function zoomFor(kind: PlaceKind): number {
  if (kind === 'address') return 17;
  if (kind === 'area') return 14;
  return 16;
}

/** "Czerniakowska 12a" for a typed number, otherwise the name. */
export function placeLabel(place: Place): string {
  return place.number ? `${place.name} ${place.number}` : place.name;
}

let loaded: Promise<IndexedPlace[]> | undefined;

/** Loads places.json once, on the first search (it is precached for offline use). */
export function loadPlaces(): Promise<IndexedPlace[]> {
  loaded ??= fetch(PLACES_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`places.json: HTTP ${res.status}`);
      return res.json() as Promise<PlaceRow[]>;
    })
    .then(indexPlaces)
    .catch((err: unknown) => {
      loaded = undefined;
      throw err;
    });
  return loaded;
}

/** House-level results from the server (only when online). */
export async function geocodeOnline(query: string, signal?: AbortSignal): Promise<Place[]> {
  const res = await fetch(apiUrl(`/api/geocode?q=${encodeURIComponent(query)}`), { signal });
  if (!res.ok) return [];
  const body = (await res.json()) as { results?: Place[] };
  return body.results ?? [];
}
