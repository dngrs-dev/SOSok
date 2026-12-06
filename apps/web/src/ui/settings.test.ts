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

  it('turns the old default light theme into "follow the phone" (v2 → v3)', () => {
    expect(migrateSettings({ batterySaver: false, theme: 'light' }, 2)).toEqual({
      batterySaver: false,
      theme: 'system',
    });
    expect(migrateSettings({ batterySaver: false, theme: 'dark' }, 1)).toEqual({
      batterySaver: false,
      theme: 'dark',
    });
  });

  it('leaves current settings alone', () => {
    expect(migrateSettings({ batterySaver: false, theme: 'light' }, 3)).toEqual({
      batterySaver: false,
      theme: 'light',
    });
    expect(migrateSettings({ batterySaver: false, theme: 'dark' }, 3)).toEqual({
      batterySaver: false,
      theme: 'dark',
    });
  });
});
