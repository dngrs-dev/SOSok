import { describe, expect, it } from 'vitest';
import type { Resource } from '@/mocks/types';
import { compassPoint, formatDistance, nearestResources } from './nearest';

function res(id: string, lat: number, lon: number, extra: Partial<Resource> = {}): Resource {
  return {
    id,
    type: 'water',
    name: id,
    lat,
    lon,
    status: 'ok',
    statusConfirmedAt: 1,
    confirmations: [],
    source: 'osm',
    ...extra,
  };
}

const origin = { lat: 52.23, lon: 21.0 };

describe('nearestResources', () => {
  const list = [
    res('far', 52.25, 21.0),
    res('near', 52.231, 21.0),
    res('mid', 52.235, 21.0),
    res('empty', 52.2301, 21.0, { status: 'empty' }),
    res('closed', 52.2302, 21.0, { status: 'closed' }),
    res('pharmacy', 52.2303, 21.0, { type: 'meds' }),
    res('unknown', 52.24, 21.0, { status: 'unknown' }),
  ];

  it('returns the 3 nearest possibly working points of the wanted type', () => {
    const ids = nearestResources(list, origin, ['water']).map((r) => r.resource.id);
    expect(ids).toEqual(['near', 'mid', 'unknown']);
  });

  it('respects types and limit', () => {
    const ids = nearestResources(list, origin, ['water', 'meds'], 2).map((r) => r.resource.id);
    expect(ids).toEqual(['pharmacy', 'near']);
  });

  it('computes distance in meters and bearing', () => {
    const [first] = nearestResources([res('n', 52.239, 21.0)], origin, ['water']);
    expect(first!.distanceM).toBeGreaterThan(990);
    expect(first!.distanceM).toBeLessThan(1010);
    expect(first!.bearingDeg).toBeCloseTo(0, 0);
    const [east] = nearestResources([res('e', 52.23, 21.01)], origin, ['water']);
    expect(compassPoint(east!.bearingDeg)).toBe('e');
  });
});

describe('compassPoint', () => {
  it('maps bearings to 8 compass points', () => {
    expect(compassPoint(0)).toBe('n');
    expect(compassPoint(44)).toBe('ne');
    expect(compassPoint(180)).toBe('s');
    expect(compassPoint(350)).toBe('n');
    expect(compassPoint(-90)).toBe('w');
  });
});

describe('formatDistance', () => {
  it('rounds to friendly units', () => {
    expect(formatDistance(43, 'pl')).toBe('40 m');
    expect(formatDistance(3, 'pl')).toBe('10 m');
    expect(formatDistance(238, 'pl')).toBe('250 m');
    expect(formatDistance(1234, 'pl')).toBe('1,2 km');
    expect(formatDistance(1234, 'en')).toBe('1.2 km');
    expect(formatDistance(15400, 'en')).toBe('15 km');
  });
});
