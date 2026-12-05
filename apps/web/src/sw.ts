/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  matchPrecache,
  precacheAndRoute,
} from 'workbox-precaching';
import { createPartialResponse } from 'workbox-range-requests';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

/*
 * The PMTiles basemap is read with HTTP Range requests. The precache stores
 * the whole file, so range requests are answered with 206 slices of it.
 * This route is registered before the precache route so it wins.
 */
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.endsWith('.pmtiles'),
  async ({ request }) => {
    const cached = await matchPrecache(new URL(request.url).pathname);
    if (!cached) return fetch(request);
    if (request.headers.has('range')) return createPartialResponse(request, cached);
    return cached;
  },
);

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// SPA navigation: every route (/, /zglos, /wolontariusz, /sztab ...) works offline.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api\//] }),
);

self.skipWaiting();
clientsClaim();
