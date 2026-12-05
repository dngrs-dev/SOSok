/**
 * Base URL of the HQ server API. Empty in production (the server serves the
 * PWA on the same origin); `VITE_API_URL` points the Vite dev server at it.
 */
export const API_BASE_URL =
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_URL ?? '';

/** Absolute URL of an API path such as `/api/verification`. */
export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}
