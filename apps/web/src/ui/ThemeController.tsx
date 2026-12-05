import { useEffect } from 'react';
import { useEffectiveTheme, useSettings } from './settings';

/** Applies theme and battery-saver motion settings to <html>. */
export function ThemeController() {
  const theme = useEffectiveTheme();
  const saver = useSettings((s) => s.batterySaver);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('reduce-motion', saver);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#000000' : '#ffffff');
  }, [theme, saver]);
  return null;
}
