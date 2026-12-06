import { describe, expect, it } from 'vitest';
import { formatHlc, type Report } from '@sosok/shared';
import { syncProfile, toUiMyReport, toUiProgress, toUiSyncStatus } from './compat.js';

const report: Report = {
  id: 'r1',
  deviceId: 'dev-a',
  category: 'no_water',
  severity: 2,
  lat: 52.2,
  lon: 21,
  createdHlc: formatHlc({ wall: 1_764_940_800_000, counter: 3, deviceId: 'dev-a' }),
  channel: 'net',
};

describe('compat', () => {
  it('maps my reports to the UI shape', () => {
    expect(toUiMyReport({ ...report, progress: 'verified', incidentId: 'i1' })).toEqual({
      report,
      progress: 'verified',
      createdAt: 1_764_940_800_000,
      statusAt: 1_764_940_800_000,
      hidden: false,
    });
  });

  it('shows a dismissed report as sent', () => {
    expect(toUiProgress('dismissed')).toBe('sent');
    expect(toUiProgress('in_progress')).toBe('in_progress');
  });

  it('maps the sync status', () => {
    expect(toUiSyncStatus({ connection: 'syncing', queued: 3 })).toEqual({
      online: true,
      syncing: true,
      queued: 3,
      testOffline: false,
    });
    expect(toUiSyncStatus({ connection: 'offline', queued: 0, testOffline: true })).toEqual({
      online: false,
      syncing: false,
      queued: 0,
      testOffline: true,
    });
  });

  it('battery saver batches sync and drops the live stream', () => {
    expect(syncProfile(true)).toEqual({ intervalMs: 300_000, live: false });
    expect(syncProfile(false).live).toBe(true);
  });
});
