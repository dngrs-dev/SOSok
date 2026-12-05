import { layers, namedFlavor } from '@protomaps/basemaps';
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { FeatureCollection, Point } from 'geojson';
import type { Resource } from '@/api';
import type { Theme } from '@/ui/settings';
import { statusConfidence } from './ageing';
import type { ProblemPoint } from './problems';

/** Warsaw extract bounds (see scripts/fetch-tiles.ts), with a small margin. */
export const WARSAW_BOUNDS: [[number, number], [number, number]] = [
  [20.75, 52.03],
  [21.38, 52.43],
];

const STATUS_COLORS = {
  ok: '#30d158',
  queue: '#ffd60a',
  empty: '#ff6961',
  closed: '#ff6961',
  unknown: '#a1a1a6',
};

export interface ResourceProps {
  id: string;
  type: Resource['type'];
  status: Resource['status'];
  /** Status shown on the map: "unknown" when the status has aged out. */
  shown: Resource['status'];
  name: string;
}

export function resourcesToGeoJson(
  list: readonly Resource[],
  now: number,
): FeatureCollection<Point, ResourceProps> {
  return {
    type: 'FeatureCollection',
    features: list.map((r) => ({
      type: 'Feature',
      id: r.id,
      geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
      properties: {
        id: r.id,
        type: r.type,
        status: r.status,
        shown: statusConfidence(r, now).uncertain ? 'unknown' : r.status,
        name: r.name,
      },
    })),
  };
}

function absolute(path: string): string {
  // Plain concatenation: new URL() would escape the {fontstack}/{range} tokens.
  return `${window.location.origin}${import.meta.env.BASE_URL}${path}`;
}

const statusColor: ExpressionSpecification = [
  'match',
  ['get', 'shown'],
  'ok',
  STATUS_COLORS.ok,
  'queue',
  STATUS_COLORS.queue,
  'empty',
  STATUS_COLORS.empty,
  'closed',
  STATUS_COLORS.closed,
  STATUS_COLORS.unknown,
];

function overlayLayers(theme: Theme): LayerSpecification[] {
  const halo = theme === 'dark' ? '#000000' : '#ffffff';
  const text = theme === 'dark' ? '#ffffff' : '#000000';
  return [
    {
      id: 'me-accuracy',
      type: 'circle',
      source: 'me',
      paint: {
        'circle-color': '#64d2ff',
        'circle-opacity': 0.18,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 8, 16, 40],
      },
    },
    {
      id: 'me-dot',
      type: 'circle',
      source: 'me',
      paint: {
        'circle-color': '#0a84ff',
        'circle-radius': 9,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 3,
      },
    },
    {
      id: 'res-circle',
      type: 'circle',
      source: 'resources',
      paint: {
        'circle-color': statusColor,
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          10,
          ['case', ['boolean', ['feature-state', 'selected'], false], 9, 5],
          14,
          ['case', ['boolean', ['feature-state', 'selected'], false], 22, 15],
          17,
          ['case', ['boolean', ['feature-state', 'selected'], false], 26, 19],
        ],
        'circle-stroke-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          '#0a84ff',
          halo,
        ],
        'circle-stroke-width': ['case', ['boolean', ['feature-state', 'selected'], false], 4, 2],
      },
    },
    {
      id: 'res-icon',
      type: 'symbol',
      source: 'resources',
      minzoom: 11.5,
      layout: {
        'icon-image': ['concat', 'res-', ['get', 'type']],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 11.5, 0.5, 14, 0.85, 17, 1.05],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'res-label',
      type: 'symbol',
      source: 'resources',
      minzoom: 15,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Medium'],
        'text-size': 14,
        'text-offset': [0, 1.6],
        'text-anchor': 'top',
        'text-max-width': 10,
        'text-optional': true,
      },
      paint: {
        'text-color': text,
        'text-halo-color': halo,
        'text-halo-width': 2,
      },
    },
  ];
}

/** Problems (incidents and unclustered reports) as map features. */
export function problemsToGeoJson(points: readonly ProblemPoint[]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: points.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
      properties: { id: p.id, category: p.category, state: p.state },
    })),
  };
}

const PROBLEM_COLORS: ExpressionSpecification = [
  'match',
  ['get', 'state'],
  'confirmed',
  '#ff453a',
  'probable',
  '#ffd60a',
  'resolved',
  '#30d158',
  '#a1a1a6',
];

function problemLayers(theme: Theme): LayerSpecification[] {
  const halo = theme === 'dark' ? '#000000' : '#ffffff';
  return [
    {
      id: 'prob-circle',
      type: 'circle',
      source: 'problems',
      paint: {
        'circle-color': PROBLEM_COLORS,
        'circle-opacity': ['case', ['==', ['get', 'state'], 'resolved'], 0.55, 1],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 5, 14, 14, 17, 18],
        'circle-stroke-color': halo,
        'circle-stroke-width': 3,
      },
    },
    {
      id: 'prob-icon',
      type: 'symbol',
      source: 'problems',
      minzoom: 11.5,
      layout: {
        'icon-image': ['concat', 'cat-', ['get', 'category']],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 11.5, 0.45, 14, 0.75, 17, 0.95],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
  ];
}

const EMPTY_FC: FeatureCollection = { type: 'FeatureCollection', features: [] };

export function buildStyle(
  theme: Theme,
  lang: string,
  resources: FeatureCollection,
  me: FeatureCollection,
  problems: FeatureCollection = EMPTY_FC,
): StyleSpecification {
  return {
    version: 8,
    glyphs: absolute('map/fonts/{fontstack}/{range}.pbf'),
    sprite: absolute(`map/sprites/v4/${theme}`),
    sources: {
      protomaps: {
        type: 'vector',
        url: `pmtiles://${absolute('map/warsaw.pmtiles')}`,
        attribution: '<a href="https://openstreetmap.org/copyright">© OpenStreetMap</a>',
      },
      resources: { type: 'geojson', data: resources, promoteId: 'id' },
      me: { type: 'geojson', data: me },
      problems: { type: 'geojson', data: problems, promoteId: 'id' },
    },
    layers: [
      ...layers('protomaps', namedFlavor(theme), { lang }),
      ...overlayLayers(theme),
      ...problemLayers(theme),
    ],
  };
}
