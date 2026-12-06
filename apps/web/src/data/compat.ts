/**
 * Pure mappings from the data layer to the shapes the UI (M1, `src/api.ts`)
 * was built against, so screens need no changes when mocks are swapped for
 * the real engine.
 */
import { parseHlc, type Report, type ReportProgress } from '@sosok/shared';
import type { SyncStatus } from './sync.js';

/** Steps "My reports" shows. A dismissed (false alarm) report counts as delivered. */
export type UiReportProgress = Exclude<ReportProgress, 'dismissed'>;

export interface UiMyReport {
  report: Report;
  progress: UiReportProgress;
  /** Epoch ms the report was created (from its HLC). */
  createdAt: number;
  statusAt: number;
  hidden: boolean;
}

export interface UiSyncStatus {
  online: boolean;
  syncing: boolean;
  /** Ops waiting in the outbox. */
  queued: number;
  /** The hidden test switch pretends there is no network. */
  testOffline: boolean;
}

export function toUiProgress(progress: ReportProgress): UiReportProgress {
  // Staff marked the incident a false alarm: the report did arrive, it just
  // led nowhere. "Sent" is true and does not alarm the resident.
  return progress === 'dismissed' ? 'sent' : progress;
}

export function toUiMyReport(
  item: Report & {
    progress: ReportProgress;
    incidentId?: string;
    statusAt?: number;
    hidden?: boolean;
  },
): UiMyReport {
  const { progress, incidentId: _incidentId, statusAt, hidden = false, ...report } = item;
  let createdAt = 0;
  try {
    createdAt = parseHlc(report.createdHlc).wall;
  } catch {
    // Malformed HLCs never pass validation; keep 0 just in case.
  }
  return {
    report,
    progress: toUiProgress(progress),
    createdAt,
    statusAt: statusAt ?? createdAt,
    hidden,
  };
}

export function toUiSyncStatus(status: SyncStatus): UiSyncStatus {
  return {
    online: status.connection !== 'offline',
    syncing: status.connection === 'syncing',
    queued: status.queued,
    testOffline: status.testOffline ?? false,
  };
}

export interface SyncProfile {
  /** Pull interval while online, ms. */
  intervalMs: number;
  /** Keep the server-sent events stream open. */
  live: boolean;
}

/** Normal: poll every 15 s plus live hints. Battery saver: batch every 5 min. */
export function syncProfile(batterySaver: boolean): SyncProfile {
  return batterySaver
    ? { intervalMs: 5 * 60_000, live: false }
    : { intervalMs: 15_000, live: true };
}
