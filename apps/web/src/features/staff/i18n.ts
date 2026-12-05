/**
 * Dashboard strings live in the app dictionaries under `staff` (one source
 * for PL and EN); the dashboard reads them as a typed object.
 */
import en from '@/i18n/en.json';
import pl from '@/i18n/pl.json';

export type StaffLanguage = 'pl' | 'en';

export const staffMessages: Record<StaffLanguage, typeof pl.staff> = { pl: pl.staff, en: en.staff };

export function staffLanguage(language: string | undefined): StaffLanguage {
  return language?.startsWith('en') ? 'en' : 'pl';
}
