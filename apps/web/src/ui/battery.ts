import { useEffect, useState } from 'react';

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

export type BatteryTone = 'ok' | 'low' | 'critical';

/** Colour band of the battery indicator: green, orange or red. */
export function batteryTone(level: number): BatteryTone {
  if (level < CRITICAL_BATTERY) return 'critical';
  if (level < LOW_BATTERY) return 'low';
  return 'ok';
}
