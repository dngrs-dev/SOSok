import { describe, expect, it } from 'vitest';
import { defaultSeverity, GRID_CATEGORIES, isGridCategory } from './categories';
import { fitWithin } from './photo';

describe('report categories', () => {
  it('has 6-8 grid categories (PLAN.md F3)', () => {
    expect(GRID_CATEGORIES.length).toBeGreaterThanOrEqual(6);
    expect(GRID_CATEGORIES.length).toBeLessThanOrEqual(8);
  });

  it('gives SOS the top severity', () => {
    expect(defaultSeverity('sos_medical')).toBe(3);
    expect(defaultSeverity('sos_trapped')).toBe(3);
    expect(defaultSeverity('no_water')).toBe(1);
  });

  it('validates route params', () => {
    expect(isGridCategory('fire')).toBe(true);
    expect(isGridCategory('sos_medical')).toBe(false);
    expect(isGridCategory(undefined)).toBe(false);
  });
});

describe('fitWithin', () => {
  it('scales down keeping aspect ratio', () => {
    expect(fitWithin(4000, 3000, 320)).toEqual({ w: 320, h: 240 });
    expect(fitWithin(1000, 2000, 320)).toEqual({ w: 160, h: 320 });
  });

  it('never upscales', () => {
    expect(fitWithin(100, 50, 320)).toEqual({ w: 100, h: 50 });
  });
});
