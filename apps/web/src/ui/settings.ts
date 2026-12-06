import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Language = 'pl' | 'en';
/** The theme the screen uses. */
export type Theme = 'dark' | 'light';
/** The theme the user picked; "system" follows the phone. */
export type ThemeChoice = 'system' | Theme;

export interface LastLocation {
  lat: number;
  lon: number;
  accuracyM?: number;
  at: number;
}

export interface SettingsState {
  language: Language;
  theme: ThemeChoice;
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
  /**
   * "Eter" (PLAN.md F5): keep the microphone open while the app is on screen
   * and show signed HQ announcements heard as sound. Off until the user turns
   * it on, because it needs the microphone permission. Older stored settings
   * get the default through the persist merge.
   */
  eterListen: boolean;
  lastLocation: LastLocation | null;
}

export const useSettings = create<SettingsState>()(
  persist(
    (): SettingsState => ({
      language: 'pl',
      theme: 'system',
      batterySaver: false,
      saverAuto: false,
      saverOptOut: false,
      onboardingDone: false,
      installDismissed: false,
      eterListen: false,
      lastLocation: null,
    }),
    { name: 'sosok-settings', version: 3, migrate: migrateSettings },
  ),
);

/**
 * Upgrades settings stored by an older version of the app.
 * v1 → v2: "Low data" became part of the battery saver.
 * v2 → v3: the theme can follow the phone; the old default "light" becomes "system".
 */
export function migrateSettings(persisted: unknown, version: number): SettingsState {
  const state = { ...(persisted as Record<string, unknown>) };
  if (version < 2) {
    state.batterySaver = state.batterySaver === true || state.lowData === true;
    delete state.lowData;
  }
  if (version < 3 && state.theme === 'light') state.theme = 'system';
  return state as unknown as SettingsState;
}

export function setSettings(patch: Partial<SettingsState>): void {
  useSettings.setState(patch);
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

function subscribeSystemTheme(onChange: () => void): () => void {
  const query = window.matchMedia?.(DARK_QUERY);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

/** The phone's own light/dark setting. */
function useSystemTheme(): Theme {
  return useSyncExternalStore(
    subscribeSystemTheme,
    () => (window.matchMedia?.(DARK_QUERY).matches ? 'dark' : 'light'),
    () => 'light',
  );
}

/** The theme actually applied: battery saver always uses the dark (OLED) theme. */
export function useEffectiveTheme(): Theme {
  const choice = useSettings((s) => s.theme);
  const saver = useSettings((s) => s.batterySaver);
  const system = useSystemTheme();
  if (saver) return 'dark';
  return choice === 'system' ? system : choice;
}
