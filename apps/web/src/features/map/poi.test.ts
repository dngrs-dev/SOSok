import { describe, expect, it } from 'vitest';
import { parsePoi } from './poi';

describe('parsePoi', () => {
  it('maps features to resources with unknown status', () => {
    const list = parsePoi({
      features: [
        {
          geometry: { type: 'Point', coordinates: [21.01, 52.23] },
          properties: { id: 'osm:node/1', type: 'water', name: 'Studnia', source: 'osm' },
        },
      ],
    });
    expect(list).toEqual([
      {
        id: 'osm:node/1',
        type: 'water',
        name: 'Studnia',
        lat: 52.23,
        lon: 21.01,
        status: 'unknown',
        statusConfirmedAt: 0,
        confirmations: [],
        source: 'osm',
      },
    ]);
  });

  it('skips unknown types and broken coordinates', () => {
    const list = parsePoi({
      features: [
        {
          geometry: { type: 'Point', coordinates: [21, 52] },
          // @ts-expect-error testing invalid input
          properties: { id: 'x', type: 'bakery', name: '', source: 'osm' },
        },
        {
          geometry: { type: 'Point', coordinates: [Number.NaN, 52] },
          properties: { id: 'y', type: 'meds', name: '', source: 'osm' },
        },
      ],
    });
    expect(list).toEqual([]);
  });
});
