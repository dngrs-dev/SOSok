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
  /** GPS on demand only, no map animations, forced dark theme, batched sync (M2). */
  batterySaver: boolean;
  /** No photos, deltas only (M2). */
  lowData: boolean;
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
      lowData: false,
      onboardingDone: false,
      installDismissed: false,
      lastLocation: null,
    }),
    { name: 'sosok-settings', version: 1 },
  ),
);

export function setSettings(patch: Partial<SettingsState>): void {
  useSettings.setState(patch);
}

/** The theme actually applied: battery saver always uses the dark (OLED) theme. */
export function useEffectiveTheme(): Theme {
  const theme = useSettings((s) => s.theme);
  const saver = useSettings((s) => s.batterySaver);
  return saver ? 'dark' : theme;
}
