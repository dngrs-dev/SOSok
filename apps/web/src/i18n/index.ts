import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { useSettings } from '@/ui/settings';
import en from './en.json';
import pl from './pl.json';

export const SUPPORTED_LANGUAGES = ['pl', 'en'] as const;

void i18n.use(initReactI18next).init({
  resources: { pl: { translation: pl }, en: { translation: en } },
  lng: useSettings.getState().language,
  fallbackLng: 'pl',
  interpolation: { escapeValue: false },
  returnNull: false,
});

function applyLanguage(lng: string): void {
  if (i18n.language !== lng) void i18n.changeLanguage(lng);
  document.documentElement.lang = lng;
}

applyLanguage(useSettings.getState().language);
useSettings.subscribe((s) => applyLanguage(s.language));

export default i18n;
