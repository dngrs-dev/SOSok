import { registerSW } from 'virtual:pwa-register';
import { toast } from './toast';

/**
 * Registers the service worker that precaches the app shell, the Warsaw
 * basemap and POIs. After the first visit the app starts in airplane mode.
 */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  registerSW({
    immediate: true,
    onOfflineReady() {
      toast('pwa.offlineReady');
    },
    onRegisterError(error: unknown) {
      console.error('Service worker registration failed', error);
    },
  });
}
