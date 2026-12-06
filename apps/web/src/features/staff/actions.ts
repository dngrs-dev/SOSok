import { fromBase64, type Broadcast } from '@sosok/shared';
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
 * "Eter" (PLAN.md F5, P2): plays the newest announcement as a signed sound
 * packet through this computer's speakers (or a radio plugged into it).
 */
export async function playLatestBroadcast(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const list = await fetchImpl(apiUrl('/api/broadcasts?since=0'));
  if (!list.ok) throw new Error('Announcements could not be loaded');
  const { broadcasts } = (await list.json()) as { broadcasts: { seq: number }[] };
  const latest = broadcasts.at(-1);
  if (!latest) return false;
  return playBroadcast(latest.seq, fetchImpl);
}

/** Play one announcement (by seq) as a signed sound packet. */
export async function playBroadcast(
  seq: number,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const res = await fetchImpl(apiUrl(`/api/broadcasts/${seq}/eter`));
  if (!res.ok) throw new Error('Sound packet could not be loaded');
  const { packet } = (await res.json()) as { packet: string };
  const { playPacket } = await import('@/channels/eter');
  await playPacket(fromBase64(packet));
  return true;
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
): Promise<number | undefined> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['x-staff-token'] = token;
  const response = await fetchImpl(apiUrl('/api/broadcast'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ kind, payload: { message } }),
  });
  if (response.status === 401) throw new StaffAuthError();
  if (!response.ok) throw new Error('Broadcast could not be published');
  const created = (await response.json().catch(() => undefined)) as { seq?: number } | undefined;
  return created?.seq;
}

export interface PresentationReset {
  reports: number;
  incidents: number;
  volunteers: number;
}

/** Hidden demo room: wipe the server and load the presentation data set. */
export async function resetPresentation(
  token = '',
  fetchImpl: typeof fetch = fetch,
): Promise<PresentationReset> {
  const headers: Record<string, string> = {};
  if (token) headers['x-staff-token'] = token;
  const response = await fetchImpl(apiUrl('/api/demo/reset'), { method: 'POST', headers });
  if (response.status === 401) throw new StaffAuthError();
  if (!response.ok) throw new Error('Presentation data could not be restored');
  return (await response.json()) as PresentationReset;
}
