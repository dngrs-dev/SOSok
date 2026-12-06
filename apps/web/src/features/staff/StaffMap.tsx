import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  Map as LibreMap,
  Marker,
  Popup,
  type GeoJSONSource,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import { type Incident, orderedReports, type Report, type Resource } from '@sosok/shared';
import 'maplibre-gl/dist/maplibre-gl.css';
import { ensureProtocol } from '@/features/map/MapView';
import { placePin } from '@/features/map/placePin';
import { useSettings } from '@/ui/settings';

const emptyStyle: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [
    { id: 'staff-background', type: 'background', paint: { 'background-color': '#f4f6f7' } },
  ],
};

/** Incident fills; every one carries black text in the dashboard pills (≥ 7:1). */
export const INCIDENT_COLORS = {
  unverified: '#a1a1a6',
  probable: '#ffd60a',
  confirmed: '#ff6961',
  in_progress: '#64d2ff',
  resolved: '#30d158',
  false_alarm: '#6e6e73',
} as const;

type MapIncident = Incident & { mapStatus: keyof typeof INCIDENT_COLORS };
type MapPoint = {
  id: string;
  lat: number;
  lon: number;
  status?: string;
  count?: number;
  selected?: boolean;
  /** Shown when the pointer rests on the dot. */
  label?: string;
};
function features(points: readonly MapPoint[]) {
  return {
    type: 'FeatureCollection' as const,
    features: points.map((point) => ({
      type: 'Feature' as const,
      id: point.id,
      geometry: { type: 'Point' as const, coordinates: [point.lon, point.lat] },
      properties: {
        id: point.id,
        status: point.status ?? '',
        count: point.count ?? 1,
        selected: !!point.selected,
        label: point.label ?? '',
      },
    })),
  };
}

interface StaffMapProps {
  incidents: readonly MapIncident[];
  reports: readonly Report[];
  resources: readonly Resource[];
  heatmap: boolean;
  onSelect(id: string): void;
  /** A water, shelter, power or hospital point was clicked. */
  onSelectResource(id: string): void;
  selectedResourceId?: string;
  /** Name and status of a point, for the hover label. */
  resourceLabel(resource: Resource): string;
  label: string;
  unavailableLabel: string;
  style?: StyleSpecification;
  selectedId?: string;
  focus?: { lat: number; lon: number; zoom?: number };
  /** Controls drawn over the map (the address search). */
  overlay?: ReactNode;
  /** A searched address, shown as a labelled pin. */
  pin?: { lat: number; lon: number; label: string } | null;
  visible: boolean;
}

function incidentFeatures(props: StaffMapProps) {
  return features(
    props.incidents.map((incident) => ({
      ...incident,
      status: incident.mapStatus,
      count: incident.reportIds.length,
      selected: incident.id === props.selectedId,
    })),
  );
}

function resourceFeatures(props: StaffMapProps) {
  return features(
    props.resources.map((resource) => ({
      ...resource,
      selected: resource.id === props.selectedResourceId,
      label: props.resourceLabel(resource),
    })),
  );
}

/** Layers that open something when clicked, topmost first. */
const CLICKABLE = ['staff-incidents', 'staff-resources'];
/** Extra pixels around a dot that still count as a hit (fingers, small dots). */
const HIT_SLOP = 8;

export function StaffMap(props: StaffMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LibreMap | null>(null);
  const current = useRef(props);
  const appliedStyle = useRef<StyleSpecification | undefined>(undefined);
  const [unavailable, setUnavailable] = useState(false);
  const saver = useSettings((s) => s.batterySaver);

  useLayoutEffect(() => {
    current.current = props;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let map: LibreMap;
    try {
      ensureProtocol();
      appliedStyle.current = current.current.style ?? emptyStyle;
      map = new LibreMap({
        container,
        style: appliedStyle.current,
        center: [21.022, 52.202],
        zoom: 12.1,
        minZoom: 9,
        renderWorldCopies: false,
      });
    } catch {
      // The queue is still usable on devices without WebGL.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUnavailable(true);
      return;
    }

    mapRef.current = map;
    const resize = new ResizeObserver(() => {
      if (container.clientWidth > 0) map.resize();
    });
    resize.observe(container);

    map.on('style.load', () => {
      if (map.getSource('staff-incidents')) return;
      const data = current.current;
      map.addSource('staff-reports', {
        type: 'geojson',
        data: features(orderedReports(data.reports)),
      });
      map.addSource('staff-resources', { type: 'geojson', data: resourceFeatures(data) });
      map.addSource('staff-incidents', { type: 'geojson', data: incidentFeatures(data) });
      map.addLayer({
        id: 'staff-heatmap',
        type: 'heatmap',
        source: 'staff-reports',
        layout: { visibility: data.heatmap ? 'visible' : 'none' },
        paint: { 'heatmap-radius': 36, 'heatmap-opacity': 0.7 },
      });
      map.addLayer({
        id: 'staff-resources',
        type: 'circle',
        source: 'staff-resources',
        layout: { 'circle-sort-key': ['case', ['boolean', ['get', 'selected'], false], 1, 0] },
        paint: {
          'circle-radius': ['case', ['boolean', ['get', 'selected'], false], 10, 6],
          'circle-stroke-width': ['case', ['boolean', ['get', 'selected'], false], 4, 2],
          'circle-stroke-color': '#fff',
          'circle-color': [
            'match',
            ['get', 'status'],
            'ok',
            '#15856b',
            'queue',
            '#c18712',
            'empty',
            '#777285',
            'closed',
            '#777285',
            '#5b7d9c',
          ],
        },
      });
      map.addLayer({
        id: 'staff-incidents',
        type: 'circle',
        source: 'staff-incidents',
        layout: { 'circle-sort-key': ['case', ['boolean', ['get', 'selected'], false], 1, 0] },
        paint: {
          'circle-radius': [
            'case',
            ['boolean', ['get', 'selected'], false],
            16,
            ['interpolate', ['linear'], ['get', 'count'], 1, 8, 10, 15, 40, 24],
          ],
          'circle-stroke-color': [
            'case',
            ['boolean', ['get', 'selected'], false],
            '#ffffff',
            '#000000',
          ],
          'circle-stroke-width': ['case', ['boolean', ['get', 'selected'], false], 4, 1],
          'circle-color': [
            'match',
            ['get', 'status'],
            'probable',
            INCIDENT_COLORS.probable,
            'confirmed',
            INCIDENT_COLORS.confirmed,
            'in_progress',
            INCIDENT_COLORS.in_progress,
            'resolved',
            INCIDENT_COLORS.resolved,
            'false_alarm',
            INCIDENT_COLORS.false_alarm,
            INCIDENT_COLORS.unverified,
          ],
        },
      });
    });
    // One handler for both layers: an incident drawn over a point wins, and a
    // click a few pixels off a small dot still counts.
    const hitAt = (event: MapMouseEvent) => {
      if (!CLICKABLE.every((layer) => map.getLayer(layer))) return undefined;
      const { x, y } = event.point;
      return map.queryRenderedFeatures(
        [
          [x - HIT_SLOP, y - HIT_SLOP],
          [x + HIT_SLOP, y + HIT_SLOP],
        ],
        { layers: CLICKABLE },
      )[0];
    };
    const hover = new Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: 'staff-popup',
    });
    map.on('click', (event) => {
      const hit = hitAt(event);
      const id = hit?.properties?.id;
      if (typeof id !== 'string') return;
      hover.remove();
      if (hit?.layer.id === 'staff-incidents') current.current.onSelect(id);
      else current.current.onSelectResource(id);
    });
    map.on('mousemove', (event) => {
      const hit = hitAt(event);
      map.getCanvas().style.cursor = hit ? 'pointer' : '';
      const label = hit?.layer.id === 'staff-resources' ? hit.properties?.label : undefined;
      if (typeof label === 'string' && label) {
        hover.setLngLat(event.lngLat).setText(label).addTo(map);
      } else {
        hover.remove();
      }
    });
    map.on('mouseout', () => hover.remove());
    return () => {
      resize.disconnect();
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const style = props.style ?? emptyStyle;
    if (appliedStyle.current !== style) {
      appliedStyle.current = style;
      map.setStyle(style, { diff: false });
    }
    const source = map.getSource<GeoJSONSource>('staff-incidents');
    if (!source) return;
    source.setData(incidentFeatures(props));
    map.getSource<GeoJSONSource>('staff-reports')?.setData(features(orderedReports(props.reports)));
    map.getSource<GeoJSONSource>('staff-resources')?.setData(resourceFeatures(props));
    map.setLayoutProperty('staff-heatmap', 'visibility', props.heatmap ? 'visible' : 'none');
  }, [props]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !props.focus) return;
    if (map.getContainer().clientWidth > 0) map.resize();
    const camera = {
      center: [props.focus.lon, props.focus.lat] as [number, number],
      zoom: props.focus.zoom ?? Math.max(map.getZoom(), 15),
    };
    if (saver || matchMedia('(prefers-reduced-motion: reduce)').matches) map.jumpTo(camera);
    else map.easeTo({ ...camera, duration: 500 });
  }, [props.focus, props.visible, saver]);

  const pinRef = useRef<Marker | null>(null);
  const { lat: pinLat, lon: pinLon, label: pinLabel } = props.pin ?? {};
  useEffect(() => {
    pinRef.current?.remove();
    pinRef.current = null;
    const map = mapRef.current;
    if (!map || pinLat === undefined || pinLon === undefined) return;
    pinRef.current = new Marker({ element: placePin(pinLabel ?? ''), anchor: 'bottom' })
      .setLngLat([pinLon, pinLat])
      .addTo(map);
  }, [pinLat, pinLon, pinLabel]);

  return (
    <div className="staff-map">
      <div className="staff-map__canvas" ref={containerRef} aria-label={props.label} />
      {props.overlay}
      {unavailable && <p role="status">{props.unavailableLabel}</p>}
    </div>
  );
}
