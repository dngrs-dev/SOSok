import {
  addProtocol,
  AttributionControl,
  Map as MlMap,
  Marker,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureCollection } from 'geojson';
import type { Resource } from '@/api';
import { cn } from '@/ui/cn';
import { WARSAW_CENTER } from '@/ui/geolocation';
import { useEffectiveTheme, useSettings } from '@/ui/settings';
import { useNow } from '@/ui/time';
import { addAllIcons, resolveMissingImage } from './mapIcons';
import { buildStyle, problemsToGeoJson, resourcesToGeoJson, WARSAW_BOUNDS } from './mapStyle';
import { placePin } from './placePin';
import type { ProblemPoint } from './problems';
import type { LatLon } from './nearest';

let protocolAdded = false;
/** MapLibre worker and the pmtiles protocol; call before creating any map. */
export function ensureProtocol(): void {
  if (protocolAdded) return;
  // MapLibre 6 loads its worker from a separate file; point it at the bundled copy.
  setWorkerUrl(new URL(workerUrl, window.location.href).href);
  addProtocol('pmtiles', new Protocol().tile);
  protocolAdded = true;
}

export interface MapFocus extends LatLon {
  zoom?: number;
  /** Change the key to fly to the same place again. */
  key: number;
}

export interface MapViewProps {
  resources?: readonly Resource[];
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  userLocation?: (LatLon & { accuracyM?: number }) | null;
  /** Report location picker: shows a marker and moves it on tap. */
  pick?: { value: LatLon | null; onChange: (p: LatLon) => void };
  focus?: MapFocus | null;
  /** A searched address, shown as a labelled pin. */
  marker?: (LatLon & { label: string }) | null;
  /** Fit the view to these points (e.g. me + nearest water). Change the key to refit. */
  fit?: { points: LatLon[]; key: string } | null;
  /** Reported problems shown to everyone (incidents and unclustered reports). */
  problems?: readonly ProblemPoint[];
  onSelectProblem?: (id: string) => void;
  /** Screen space covered by overlays (filters on top, list/card at the bottom). */
  insets?: { top: number; bottom: number };
  initialZoom?: number;
  className?: string;
  ariaLabel?: string;
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

function meToGeoJson(loc: MapViewProps['userLocation']): FeatureCollection {
  if (!loc) return EMPTY;
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: [loc.lon, loc.lat] },
      },
    ],
  };
}

/** Offline vector map of Warsaw (pmtiles) with resource and location layers. */
export function MapView({
  resources = [],
  selectedId = null,
  onSelect,
  userLocation = null,
  pick,
  focus,
  marker,
  fit,
  problems,
  onSelectProblem,
  insets,
  initialZoom = 14,
  className,
  ariaLabel,
}: MapViewProps) {
  const { i18n } = useTranslation();
  const theme = useEffectiveTheme();
  const saver = useSettings((s) => s.batterySaver);
  const now = useNow(60_000);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const placeRef = useRef<Marker | null>(null);
  const selectedRef = useRef<string | null>(null);
  const handlers = useRef({ onSelect, pick, onSelectProblem });
  const insetsRef = useRef(insets);

  const resourceData = useMemo(() => resourcesToGeoJson(resources, now), [resources, now]);
  const meData = useMemo(() => meToGeoJson(userLocation), [userLocation]);
  const problemData = useMemo(() => problemsToGeoJson(problems ?? []), [problems]);
  const dataRef = useRef({ resourceData, meData, problemData });
  // Keep the latest props for map event handlers and style rebuilds.
  useLayoutEffect(() => {
    handlers.current = { onSelect, pick, onSelectProblem };
    insetsRef.current = insets;
    dataRef.current = { resourceData, meData, problemData };
  });

  // Create the map once.
  useEffect(() => {
    if (!container.current) return;
    ensureProtocol();
    const start = pick?.value ?? userLocation ?? WARSAW_CENTER;
    const map = new MlMap({
      container: container.current,
      style: buildStyle(
        theme,
        i18n.language,
        dataRef.current.resourceData,
        dataRef.current.meData,
        dataRef.current.problemData,
      ),
      center: [start.lon, start.lat],
      zoom: initialZoom,
      minZoom: 9,
      maxZoom: 18,
      maxBounds: WARSAW_BOUNDS,
      fadeDuration: saver ? 0 : 300,
      // Attribution sits at the top right, below any overlay (see insets),
      // so bottom sheets never cover it.
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new AttributionControl({ compact: true }), 'top-right');
    map.setMissingStyleImageResolver((id) => resolveMissingImage(map, id));
    map.on('style.load', () => {
      void addAllIcons(map);
      applySelection(map, selectedRef.current, null);
    });

    map.on('click', (e: MapMouseEvent) => {
      const { pick: picker, onSelect: select, onSelectProblem: selectProblem } = handlers.current;
      if (picker) {
        picker.onChange({ lat: e.lngLat.lat, lon: e.lngLat.lng });
        return;
      }
      const pad = 14; // forgiving tap area for fingers
      const box: [[number, number], [number, number]] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      // Problems are drawn on top, so they win a tap.
      const problem = map.queryRenderedFeatures(box, { layers: ['prob-circle'] })[0];
      const problemId = problem?.properties?.['id'];
      if (selectProblem && typeof problemId === 'string') {
        selectProblem(problemId);
        return;
      }
      const hits = map.queryRenderedFeatures(box, { layers: ['res-circle'] });
      const id = hits[0]?.properties?.['id'];
      select?.(typeof id === 'string' ? id : null);
    });
    map.on('mouseenter', 'res-circle', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'res-circle', () => (map.getCanvas().style.cursor = ''));
    map.on('mouseenter', 'prob-circle', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'prob-circle', () => (map.getCanvas().style.cursor = ''));

    mapRef.current = map;
    return () => {
      markerRef.current?.remove();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // The map is created once; later prop changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Theme or language switch: rebuild the basemap style with the current data.
  const styleKey = `${theme}:${i18n.language}`;
  const appliedStyle = useRef(styleKey);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedStyle.current === styleKey) return;
    appliedStyle.current = styleKey;
    map.setStyle(
      buildStyle(
        theme,
        i18n.language,
        dataRef.current.resourceData,
        dataRef.current.meData,
        dataRef.current.problemData,
      ),
    );
  }, [styleKey, theme, i18n.language]);

  useEffect(() => {
    const src = mapRef.current?.getSource<GeoJSONSource>('resources');
    src?.setData(resourceData);
  }, [resourceData]);

  useEffect(() => {
    const src = mapRef.current?.getSource<GeoJSONSource>('me');
    src?.setData(meData);
  }, [meData]);

  useEffect(() => {
    mapRef.current?.getSource<GeoJSONSource>('problems')?.setData(problemData);
  }, [problemData]);

  useEffect(() => {
    const map = mapRef.current;
    const prev = selectedRef.current;
    selectedRef.current = selectedId;
    if (map?.isStyleLoaded()) applySelection(map, selectedId, prev);
  }, [selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    const opts = {
      center: [focus.lon, focus.lat] as [number, number],
      zoom: Math.max(map.getZoom(), focus.zoom ?? 15),
      padding: cameraPadding(insetsRef.current, 0),
    };
    if (saver) map.jumpTo(opts);
    else map.flyTo({ ...opts, duration: 800 });
    // Only react to a new focus request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || focus || !fit || fit.points.length === 0) return;
    let w = 180;
    let s = 90;
    let e = -180;
    let n = -90;
    for (const p of fit.points) {
      w = Math.min(w, p.lon);
      e = Math.max(e, p.lon);
      s = Math.min(s, p.lat);
      n = Math.max(n, p.lat);
    }
    // Wait a moment so overlay sizes (ResizeObserver) are up to date.
    const timer = setTimeout(() => {
      const padding = cameraPadding(insetsRef.current, 32);
      // Keep at least 140 px of visible map even when overlays are tall.
      const height = map.getContainer().clientHeight;
      padding.bottom = Math.max(16, Math.min(padding.bottom, height - padding.top - 140));
      padding.top = Math.max(16, Math.min(padding.top, height - padding.bottom - 140));
      map.fitBounds(
        [
          [w, s],
          [e, n],
        ],
        { padding, maxZoom: 16, animate: !saver, duration: 800 },
      );
    }, 150);
    return () => clearTimeout(timer);
    // Only react to a new fit request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit?.key, focus?.key]);

  // Searched address pin.
  const markLat = marker?.lat;
  const markLon = marker?.lon;
  const markLabel = marker?.label;
  useEffect(() => {
    const map = mapRef.current;
    placeRef.current?.remove();
    placeRef.current = null;
    if (!map || markLat === undefined || markLon === undefined) return;
    placeRef.current = new Marker({ element: placePin(markLabel ?? ''), anchor: 'bottom' })
      .setLngLat([markLon, markLat])
      .addTo(map);
  }, [markLat, markLon, markLabel]);

  // Report location marker.
  const pickLat = pick?.value?.lat;
  const pickLon = pick?.value?.lon;
  const picking = !!pick;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!picking || pickLat === undefined || pickLon === undefined) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      markerRef.current = new Marker({ color: '#d70015', scale: 1.4 })
        .setLngLat([pickLon, pickLat])
        .addTo(map);
    } else {
      markerRef.current.setLngLat([pickLon, pickLat]);
    }
    if (!map.getBounds().contains([pickLon, pickLat])) map.jumpTo({ center: [pickLon, pickLat] });
  }, [picking, pickLat, pickLon]);

  return (
    <div
      ref={container}
      role="region"
      aria-label={ariaLabel}
      className={cn('h-full w-full bg-surface-2', className)}
      style={{ '--map-top': `${insets?.top ?? 0}px` } as CSSProperties}
    />
  );
}

function cameraPadding(insets: MapViewProps['insets'], extra: number) {
  return {
    top: (insets?.top ?? 0) + extra,
    bottom: (insets?.bottom ?? 0) + extra,
    left: extra,
    right: extra,
  };
}

function applySelection(map: MlMap, next: string | null, prev: string | null): void {
  if (!map.getSource('resources')) return;
  if (prev) map.setFeatureState({ source: 'resources', id: prev }, { selected: false });
  if (next) map.setFeatureState({ source: 'resources', id: next }, { selected: true });
}
