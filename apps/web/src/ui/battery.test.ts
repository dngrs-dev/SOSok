import { describe, expect, it } from 'vitest';
import { autoSaverDecision, batteryTone, type SaverSettings } from './battery';

describe('batteryTone', () => {
  it('is green from 30%, orange from 10% and red below', () => {
    expect(batteryTone(1)).toBe('ok');
    expect(batteryTone(0.3)).toBe('ok');
    expect(batteryTone(0.29)).toBe('low');
    expect(batteryTone(0.1)).toBe('low');
    expect(batteryTone(0.09)).toBe('critical');
    expect(batteryTone(0)).toBe('critical');
  });
});

describe('autoSaverDecision', () => {
  const off: SaverSettings = { batterySaver: false, saverAuto: false, saverOptOut: false };
  const low = { level: 0.15, charging: false };

  it('turns the saver on below 20% while discharging', () => {
    expect(autoSaverDecision(low, off)).toEqual({
      patch: { batterySaver: true, saverAuto: true },
      notice: 'on',
    });
    expect(autoSaverDecision({ level: 0.25, charging: false }, off)).toBeNull();
    expect(autoSaverDecision({ level: 0.15, charging: true }, off)).toBeNull();
    expect(autoSaverDecision(null, off)).toBeNull();
  });

  it('turns its own saver off when the phone charges or recovers', () => {
    const auto = { batterySaver: true, saverAuto: true, saverOptOut: false };
    expect(autoSaverDecision(low, auto)).toBeNull();
    const off = { patch: { batterySaver: false, saverAuto: false }, notice: 'off' };
    expect(autoSaverDecision({ level: 0.15, charging: true }, auto)).toEqual(off);
    expect(autoSaverDecision({ level: 0.5, charging: false }, auto)).toEqual(off);
  });

  it('never turns off a saver the user turned on', () => {
    const manual = { batterySaver: true, saverAuto: false, saverOptOut: false };
    expect(autoSaverDecision({ level: 0.9, charging: true }, manual)).toBeNull();
  });

  it('respects the user turning it off until the battery recovers', () => {
    const optOut = { ...off, saverOptOut: true };
    expect(autoSaverDecision(low, optOut)).toBeNull();
    expect(autoSaverDecision({ level: 0.5, charging: false }, optOut)).toEqual({
      patch: { saverOptOut: false },
    });
  });
});
