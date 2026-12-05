import type { Broadcast } from '@sosok/shared';
import { apiUrl } from '@/data/apiUrl';

const TOKEN_KEY = 'sosok.staffToken';

/** Staff token for `x-staff-token`, remembered on this computer only. */
export function loadStaffToken(storage: Pick<Storage, 'getItem'> = localStorage): string {
  return storage.getItem(TOKEN_KEY) ?? '';
}

export function saveStaffToken(token: string, storage: Storage = localStorage): void {
  if (token) storage.setItem(TOKEN_KEY, token);
  else storage.removeItem(TOKEN_KEY);
}

/** Replay the demo scenario on the server (`/sztab?demo`). */
export async function replayScenario(token = '', fetchImpl: typeof fetch = fetch): Promise<void> {
  const headers: Record<string, string> = {};
  if (token) headers['x-staff-token'] = token;
  const response = await fetchImpl(apiUrl('/api/demo/replay'), { method: 'POST', headers });
  if (response.status === 401) throw new StaffAuthError();
  if (!response.ok) throw new Error('Scenario could not be replayed');
}

export class StaffAuthError extends Error {
  constructor() {
    super('Staff token required');
    this.name = 'StaffAuthError';
  }
}

/**
 * Ask HQ to sign and publish an announcement. Phones verify the signature
 * with the pinned HQ key before showing it.
 */
export async function publishStaffBroadcast(
  kind: Broadcast['kind'],
  message: string,
  token = '',
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['x-staff-token'] = token;
  const response = await fetchImpl(apiUrl('/api/broadcast'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ kind, payload: { message } }),
  });
  if (response.status === 401) throw new StaffAuthError();
  if (!response.ok) throw new Error('Broadcast could not be published');
}
