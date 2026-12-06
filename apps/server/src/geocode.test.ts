import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { photonToPlaces, registerGeocode } from './geocode.js';

const PHOTON = {
  type: 'FeatureCollection',
  features: [
    {
      geometry: { coordinates: [21.0481678, 52.2134822] },
      properties: {
        type: 'house',
        name: 'Sąd Okręgowy w Warszawie',
        street: 'Czerniakowska',
        housenumber: '100',
        locality: 'Czerniaków',
        district: 'Mokotów',
      },
    },
    {
      geometry: { coordinates: [21.0481, 52.2135] },
      properties: {
        type: 'house',
        street: 'Czerniakowska',
        housenumber: '100',
        locality: 'Czerniaków',
      },
    },
    {
      geometry: { coordinates: [21.049, 52.21] },
      properties: { type: 'street', name: 'Czerniakowska', district: 'Mokotów' },
    },
    { geometry: { coordinates: [21.0, 52.2] }, properties: { type: 'house' } },
  ],
};

describe('photonToPlaces', () => {
  it('turns houses into street + number and drops duplicates and nameless hits', () => {
    expect(photonToPlaces(PHOTON)).toEqual([
      {
        name: 'Czerniakowska',
        number: '100',
        lat: 52.2134822,
        lon: 21.0481678,
        kind: 'address',
        area: 'Czerniaków',
      },
      { name: 'Czerniakowska', lat: 52.21, lon: 21.049, kind: 'street', area: 'Mokotów' },
    ]);
    expect(photonToPlaces(null)).toEqual([]);
  });
});

describe('GET /api/geocode', () => {
  it('asks Photon within Warsaw once and answers repeats from the cache', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(PHOTON)));
    const app = Fastify();
    registerGeocode(app, { fetch: fetch as unknown as typeof globalThis.fetch });
    const first = await app.inject({ url: '/api/geocode?q=Czerniakowska%20100' });
    expect(first.statusCode).toBe(200);
    expect(first.json<{ results: unknown[] }>().results).toHaveLength(2);
    const asked = String((fetch.mock.calls[0] as unknown[])[0]);
    expect(asked).toContain('bbox=20.85%2C52.09%2C21.28%2C52.37');
    expect(asked).toContain('q=Czerniakowska+100');

    await app.inject({ url: '/api/geocode?q=czerniakowska  100' });
    expect(fetch).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it('rejects empty queries and reports an unreachable geocoder as no results', async () => {
    const app = Fastify({ logger: false });
    registerGeocode(app, {
      fetch: (async () => new Response('down', { status: 503 })) as unknown as typeof fetch,
    });
    expect((await app.inject({ url: '/api/geocode?q=a' })).statusCode).toBe(400);
    const res = await app.inject({ url: '/api/geocode?q=Puławska' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ results: [] });
    await app.close();
  });
});
