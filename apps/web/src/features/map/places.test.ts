import { describe, expect, it } from 'vitest';
import { indexPlaces, normalize, parseQuery, placeLabel, searchPlaces, zoomFor } from './places';
import type { PlaceRow } from './places';

const ROWS: PlaceRow[] = [
  ['Czerniakowska', 52.20921, 21.04806, 'street', 'Marcelin'],
  ['Czerska', 52.2063, 21.0445, 'street', 'Dolny Mokotów'],
  ['Kwiatowa', 52.20363, 21.01197, 'street', 'Osiedle WSM Mokotów'],
  ['Kwiatowa', 52.32334, 20.88625, 'street', 'Dąbrowa Rajska'],
  ['Aleja Wincentego Witosa', 52.19415, 21.04914, 'street', 'Dolny Mokotów'],
  ['Plac Unii Lubelskiej', 52.2122, 21.0225, 'street', 'Mokotów'],
  ['Łazienkowska', 52.2195, 21.0446, 'street', 'Ujazdów'],
  ['Osiedle Sadyba', 52.18806, 21.05558, 'area', ''],
  ['Sadyba Best Mall', 52.18761, 21.06087, 'poi', 'Osiedle Sadyba'],
];
const index = indexPlaces(ROWS);
const MOKOTOW = { lat: 52.2, lon: 21.03 };

describe('normalize', () => {
  it('drops case, Polish letters and punctuation', () => {
    expect(normalize('Łazienkowska')).toBe('lazienkowska');
    expect(normalize('  Ząbkowska, 12 ')).toBe('zabkowska 12');
    expect(normalize('al. Witosa')).toBe('al witosa');
  });
});

describe('parseQuery', () => {
  it('splits a house number off the street', () => {
    expect(parseQuery('ul. Czerniakowska 12a')).toEqual({ text: 'czerniakowska', number: '12a' });
    expect(parseQuery('Puławska 145/3')).toEqual({ text: 'pulawska', number: '145/3' });
    expect(parseQuery('Kwiatowa, 7')).toEqual({ text: 'kwiatowa', number: '7' });
  });

  it('keeps names without a number and strips street-type words', () => {
    expect(parseQuery('al. Witosa')).toEqual({ text: 'witosa' });
    expect(parseQuery('Sadyba')).toEqual({ text: 'sadyba' });
    // A bare number is not an address.
    expect(parseQuery('112')).toEqual({ text: '112' });
  });
});

describe('searchPlaces', () => {
  it('finds a street from the start of its name, without Polish letters', () => {
    expect(searchPlaces(index, 'czerniak')[0]?.name).toBe('Czerniakowska');
    expect(searchPlaces(index, 'lazienk')[0]?.name).toBe('Łazienkowska');
  });

  it('matches any word of a long name', () => {
    expect(searchPlaces(index, 'al. Witosa')[0]?.name).toBe('Aleja Wincentego Witosa');
    expect(searchPlaces(index, 'unii lub')[0]?.name).toBe('Plac Unii Lubelskiej');
  });

  it('puts names that start with the query before names that only contain it', () => {
    const names = searchPlaces(index, 'sadyba').map((p) => p.name);
    expect(names).toEqual(['Sadyba Best Mall', 'Osiedle Sadyba']);
  });

  it('prefers the street with that name closer to the user', () => {
    const [first, second] = searchPlaces(index, 'kwiatowa', MOKOTOW);
    expect(first?.area).toBe('Osiedle WSM Mokotów');
    expect(second?.area).toBe('Dąbrowa Rajska');
  });

  it('carries the house number on streets', () => {
    const [hit] = searchPlaces(index, 'Czerniakowska 100');
    expect(hit).toMatchObject({ name: 'Czerniakowska', kind: 'street', number: '100' });
    expect(placeLabel(hit!)).toBe('Czerniakowska 100');
  });

  it('needs at least two letters and caps the list', () => {
    expect(searchPlaces(index, 'c')).toEqual([]);
    expect(searchPlaces(index, 'cz', null, 1)).toHaveLength(1);
  });
});

describe('zoomFor', () => {
  it('zooms closer for a house than for a neighbourhood', () => {
    expect(zoomFor('address')).toBeGreaterThan(zoomFor('street'));
    expect(zoomFor('street')).toBeGreaterThan(zoomFor('area'));
  });
});
