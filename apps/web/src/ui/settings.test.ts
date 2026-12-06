import { describe, expect, it } from 'vitest';
import { migrateSettings } from './settings';

describe('migrateSettings', () => {
  it('folds "low data" into the battery saver (v1 → v2)', () => {
    expect(migrateSettings({ batterySaver: false, lowData: true, theme: 'dark' }, 1)).toEqual({
      batterySaver: true,
      theme: 'dark',
    });
    expect(migrateSettings({ batterySaver: true, lowData: false }, 1)).toEqual({
      batterySaver: true,
    });
    expect(migrateSettings({ batterySaver: false, lowData: false }, 1)).toEqual({
      batterySaver: false,
    });
  });

  it('leaves current settings alone', () => {
    expect(migrateSettings({ batterySaver: false, theme: 'dark' }, 2)).toEqual({
      batterySaver: false,
      theme: 'dark',
    });
  });
});
