import { useEffect, useState } from 'react';
import { setSettings, useSettings } from './settings';
import { toast } from './toast';

interface BatteryManager extends EventTarget {
  level: number;
  charging: boolean;
}

export interface BatteryInfo {
  level: number; // 0..1
  charging: boolean;
}

/** Battery level via the Battery Status API (Chrome/Android only; null elsewhere). */
export function useBattery(): BatteryInfo | null {
  const [info, setInfo] = useState<BatteryInfo | null>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManager> };
    if (!nav.getBattery) return;
    let battery: BatteryManager | null = null;
    const update = () => battery && setInfo({ level: battery.level, charging: battery.charging });
    void nav.getBattery().then((b) => {
      battery = b;
      update();
      b.addEventListener('levelchange', update);
      b.addEventListener('chargingchange', update);
    });
    return () => {
      battery?.removeEventListener('levelchange', update);
      battery?.removeEventListener('chargingchange', update);
    };
  }, []);
  return info;
}

/** Below this level the app suggests the battery saver and the indicator turns orange. */
export const LOW_BATTERY = 0.3;
/** Below this level the indicator turns red. */
export const CRITICAL_BATTERY = 0.1;

/** Below this level, while discharging, the battery saver turns on by itself. */
export const AUTO_SAVER_BATTERY = 0.2;

export interface SaverSettings {
  batterySaver: boolean;
  /** The saver was turned on automatically, so it may turn itself off again. */
  saverAuto: boolean;
  /** The user turned the saver off while the battery was low: leave it off. */
  saverOptOut: boolean;
}

export interface SaverDecision {
  patch: Partial<SaverSettings>;
  /** Tell the user the saver changed by itself. */
  notice?: 'on' | 'off';
}

/**
 * What the automatic battery saver should do now. It turns on below 20%
 * while discharging, unless the user turned it off; it turns itself off when
 * the phone charges or recovers. A saver the user turned on is never touched.
 */
export function autoSaverDecision(
  battery: BatteryInfo | null,
  settings: SaverSettings,
): SaverDecision | null {
  if (!battery) return null;
  if (saverLow(battery)) {
    if (settings.batterySaver || settings.saverOptOut) return null;
    return { patch: { batterySaver: true, saverAuto: true }, notice: 'on' };
  }
  const patch: Partial<SaverSettings> = {};
  if (settings.saverOptOut) patch.saverOptOut = false;
  if (settings.saverAuto) {
    patch.saverAuto = false;
    if (settings.batterySaver) {
      patch.batterySaver = false;
      return { patch, notice: 'off' };
    }
  }
  return Object.keys(patch).length > 0 ? { patch } : null;
}

/** True when the battery is low enough for the automatic saver. */
export function saverLow(battery: BatteryInfo | null): boolean {
  return !!battery && !battery.charging && battery.level < AUTO_SAVER_BATTERY;
}

/** Runs the automatic battery saver while the app is open. */
export function useAutoSaver(): void {
  const battery = useBattery();
  useEffect(() => {
    const decision = autoSaverDecision(battery, useSettings.getState());
    if (!decision) return;
    setSettings(decision.patch);
    if (decision.notice === 'on') toast('settings.saverAutoOn', 'info');
    if (decision.notice === 'off') toast('settings.saverAutoOff', 'info');
  }, [battery]);
}

export type BatteryTone = 'ok' | 'low' | 'critical';

/** Colour band of the battery indicator: green, orange or red. */
export function batteryTone(level: number): BatteryTone {
  if (level < CRITICAL_BATTERY) return 'critical';
  if (level < LOW_BATTERY) return 'low';
  return 'ok';
}
