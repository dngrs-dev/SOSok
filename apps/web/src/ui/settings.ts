import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Language = 'pl' | 'en';
export type Theme = 'dark' | 'light';

export interface LastLocation {
  lat: number;
  lon: number;
  accuracyM?: number;
  at: number;
}

export interface SettingsState {
  language: Language;
  theme: Theme;
  /**
   * Battery and data saver (PLAN.md F9): GPS on demand only, no map
   * animations, forced dark theme, batched sync, no photos, deltas only.
   */
  batterySaver: boolean;
  /** The battery saver was turned on automatically at low battery. */
  saverAuto: boolean;
  /** The user turned the saver off at low battery: do not turn it on again. */
  saverOptOut: boolean;
  onboardingDone: boolean;
  installDismissed: boolean;
  lastLocation: LastLocation | null;
}

export const useSettings = create<SettingsState>()(
  persist(
    (): SettingsState => ({
      language: 'pl',
      theme: 'light',
      batterySaver: false,
      saverAuto: false,
      saverOptOut: false,
      onboardingDone: false,
      installDismissed: false,
      lastLocation: null,
    }),
    { name: 'sosok-settings', version: 2, migrate: migrateSettings },
  ),
);

/**
 * Upgrades settings stored by an older version of the app.
 * v1 → v2: "Low data" became part of the battery saver.
 */
export function migrateSettings(persisted: unknown, version: number): SettingsState {
  const state = { ...(persisted as Record<string, unknown>) };
  if (version < 2) {
    state.batterySaver = state.batterySaver === true || state.lowData === true;
    delete state.lowData;
  }
  return state as unknown as SettingsState;
}

export function setSettings(patch: Partial<SettingsState>): void {
  useSettings.setState(patch);
}

/** The theme actually applied: battery saver always uses the dark (OLED) theme. */
export function useEffectiveTheme(): Theme {
  const theme = useSettings((s) => s.theme);
  const saver = useSettings((s) => s.batterySaver);
  return saver ? 'dark' : theme;
}
