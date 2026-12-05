import { useEffect, useRef, useState } from 'react';
import { Map as LibreMap, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import { type Incident, orderedReports, type Report, type Resource } from '@sosok/shared';
import 'maplibre-gl/dist/maplibre-gl.css';
import { ensureProtocol } from '@/features/map/MapView';

const emptyStyle: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [
    { id: 'staff-background', type: 'background', paint: { 'background-color': '#15232c' } },
  ],
};

type MapPoint = { id: string; lat: number; lon: number; status?: string; count?: number };

function features(points: readonly MapPoint[]) {
  return {
    type: 'FeatureCollection' as const,
    features: points.map((point) => ({
      type: 'Feature' as const,
      id: point.id,
      geometry: { type: 'Point' as const, coordinates: [point.lon, point.lat] },
      properties: { id: point.id, status: point.status ?? '', count: point.count ?? 1 },
    })),
  };
}

interface StaffMapProps {
  incidents: readonly Incident[];
  reports: readonly Report[];
  resources: readonly Resource[];
  heatmap: boolean;
  onSelect(id: string): void;
  label: string;
  unavailableLabel: string;
  style?: StyleSpecification;
}

export function StaffMap(props: StaffMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LibreMap | null>(null);
  const current = useRef(props);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    current.current = props;
    const map = mapRef.current;
    if (!map?.getLayer('staff-heatmap')) return;
    (map.getSource('staff-incidents') as GeoJSONSource).setData(incidentFeatures(props.incidents));
    (map.getSource('staff-reports') as GeoJSONSource).setData(
      features(orderedReports(props.reports)),
    );
    (map.getSource('staff-resources') as GeoJSONSource).setData(features(props.resources));
    map.setLayoutProperty('staff-heatmap', 'visibility', props.heatmap ? 'visible' : 'none');
  }, [props]);

  useEffect(() => {
    if (!containerRef.current) return;
    let map: LibreMap;
    try {
      ensureProtocol();
      map = new LibreMap({
        container: containerRef.current,
        style: props.style ?? emptyStyle,
        center: [21.022, 52.202],
        zoom: 12.1,
      });
    } catch {
      // The constructor throws without WebGL; the queue still works then.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUnavailable(true);
      return;
    }

    mapRef.current = map;
    map.on('load', () => {
      const data = current.current;
      map.addSource('staff-reports', {
        type: 'geojson',
        data: features(orderedReports(data.reports)),
      });
      map.addSource('staff-resources', { type: 'geojson', data: features(data.resources) });
      map.addSource('staff-incidents', { type: 'geojson', data: incidentFeatures(data.incidents) });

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
        paint: {
          'circle-radius': 6,
          'circle-stroke-width': 2,
          'circle-stroke-color': '#15232c',
          'circle-color': [
            'match',
            ['get', 'status'],
            'ok',
            '#7ee7ab',
            'queue',
            '#ffc470',
            'empty',
            '#f6968a',
            'closed',
            '#f6968a',
            '#c5d1d8',
          ],
        },
      });
      map.addLayer({
        id: 'staff-incidents',
        type: 'circle',
        source: 'staff-incidents',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['get', 'count'], 1, 8, 10, 19, 40, 28],
          'circle-stroke-color': '#15232c',
          'circle-stroke-width': 2,
          'circle-color': [
            'match',
            ['get', 'status'],
            'confirmed',
            '#79e5dd',
            'probable',
            '#ffc470',
            'resolved',
            '#7ee7ab',
            'false_alarm',
            '#f6968a',
            '#c5d1d8',
          ],
        },
      });
      map.on('click', 'staff-incidents', (event) => {
        const id = event.features?.[0]?.properties?.id;
        if (typeof id === 'string') current.current.onSelect(id);
      });
    });

    return () => {
      mapRef.current = null;
      map.remove();
    };
  }, [props.style]);

  return (
    <div className="staff-map">
      <div className="staff-map__canvas" ref={containerRef} aria-label={props.label} />
      {unavailable && <p role="status">{props.unavailableLabel}</p>}
    </div>
  );
}

function incidentFeatures(incidents: readonly Incident[]) {
  return features(incidents.map((incident) => ({ ...incident, count: incident.reportIds.length })));
}
