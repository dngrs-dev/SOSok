import { expect, it, vi } from 'vitest';
import {
  loadStaffToken,
  publishStaffBroadcast,
  replayScenario,
  saveStaffToken,
  StaffAuthError,
} from './actions.js';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    clear: () => data.clear(),
    key: () => null,
    get length() {
      return data.size;
    },
  };
}

it('sends an announcement to the signing endpoint with the staff token', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue({ ok: true, status: 201, json: async () => ({ seq: 7 }) });
  expect(await publishStaffBroadcast('alert', 'Exercise announcement', 'secret', fetch)).toBe(7);
  expect(fetch).toHaveBeenCalledWith('/api/broadcast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-staff-token': 'secret' },
    body: JSON.stringify({ kind: 'alert', payload: { message: 'Exercise announcement' } }),
  });
});

it('omits the token header when none is set', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue({ ok: true, status: 201, json: async () => ({ seq: 7 }) });
  await publishStaffBroadcast('info', 'Water is back', '', fetch);
  expect(fetch.mock.calls[0]?.[1].headers).toEqual({ 'Content-Type': 'application/json' });
});

it('tells a missing token apart from other failures', async () => {
  const unauthorized = vi.fn().mockResolvedValue({ ok: false, status: 401 });
  await expect(publishStaffBroadcast('alert', 'x', '', unauthorized)).rejects.toBeInstanceOf(
    StaffAuthError,
  );
  const failed = vi.fn().mockResolvedValue({ ok: false, status: 500 });
  await expect(publishStaffBroadcast('alert', 'x', '', failed)).rejects.not.toBeInstanceOf(
    StaffAuthError,
  );
});

it('remembers the staff token and forgets an empty one', () => {
  const storage = memoryStorage();
  expect(loadStaffToken(storage)).toBe('');
  saveStaffToken('secret', storage);
  expect(loadStaffToken(storage)).toBe('secret');
  saveStaffToken('', storage);
  expect(loadStaffToken(storage)).toBe('');
});

it('replays the scenario with the staff token', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue({ ok: true, status: 201, json: async () => ({ seq: 7 }) });
  await replayScenario('secret', fetch);
  expect(fetch).toHaveBeenCalledWith('/api/demo/replay', {
    method: 'POST',
    headers: { 'x-staff-token': 'secret' },
  });
  const unauthorized = vi.fn().mockResolvedValue({ ok: false, status: 401 });
  await expect(replayScenario('', unauthorized)).rejects.toBeInstanceOf(StaffAuthError);
});
