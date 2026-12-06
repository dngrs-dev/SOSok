import {
  parseHlc,
  isPhotoOp,
  REPORT_PROGRESS,
  reportProgress,
  type Incident,
  type Report,
  type ReportProgress,
} from '@sosok/shared';
import { toUiProgress } from './compat.js';
import type { SosokDB } from './db.js';

interface ReportState extends Report {
  progress: ReportProgress;
  incidentId?: string;
}

interface ReportActivity {
  hidden?: boolean;
  statusAt?: number;
  /** Highest stage this report has reached, so it never shows going back. */
  reached?: ReportProgress;
}

/**
 * The stage to show: never lower than one already reached (a resident who
 * saw "help on the way" should not see "reached HQ" again). A false alarm
 * always shows, since that is a real outcome.
 */
export function shownProgress(current: ReportProgress, reached?: ReportProgress): ReportProgress {
  if (current === 'dismissed' || !reached || reached === 'dismissed') return current;
  return REPORT_PROGRESS.indexOf(reached) > REPORT_PROGRESS.indexOf(current) ? reached : current;
}

export const reportActivityKey = (id: string) => `report.activity:${id}`;

export async function readMyReportStates(db: SosokDB, deviceId: string): Promise<ReportState[]> {
  const mine = await db.reports.where('deviceId').equals(deviceId).toArray();
  if (mine.length === 0) return [];
  const reportIds = new Set(mine.map((r) => r.id));
  const queuedOps = await db.outbox.toCollection().primaryKeys();
  const queuedOplog = await db.oplog.bulkGet(queuedOps);
  const queuedReports = new Set(
    queuedOplog.filter((o) => o?.entity === 'report' && !isPhotoOp(o)).map((o) => o!.entityId),
  );
  const incidents = await db.incidents.toArray();
  const incidentOf = new Map<string, Incident>();
  for (const inc of incidents) {
    for (const id of inc.reportIds) if (reportIds.has(id)) incidentOf.set(id, inc);
  }
  const incidentIds = [...new Set([...incidentOf.values()].map((i) => i.id))];
  const tasks = incidentIds.length
    ? await db.tasks.where('incidentId').anyOf(incidentIds).toArray()
    : [];
  return mine
    .sort((a, b) => (a.createdHlc < b.createdHlc ? 1 : -1))
    .map((r) => {
      const incident = incidentOf.get(r.id);
      return {
        ...r,
        incidentId: incident?.id,
        progress: reportProgress({
          queued: queuedReports.has(r.id),
          incident,
          tasks: incident ? tasks.filter((t) => t.incidentId === incident.id) : [],
        }),
      };
    });
}

export async function readMyReports(db: SosokDB, deviceId: string) {
  const reports = await readMyReportStates(db, deviceId);
  const activity = await db.meta.bulkGet(reports.map((report) => reportActivityKey(report.id)));
  return reports.map((report, index) => {
    const local = activity[index]?.value as ReportActivity | undefined;
    return {
      ...report,
      progress: shownProgress(report.progress, local?.reached),
      statusAt: local?.statusAt ?? parseHlc(report.createdHlc).wall,
      hidden: local?.hidden ?? false,
    };
  });
}

// Persist visible status transitions and the highest stage reached. Call in
// the same transaction as the mutation.
export async function saveReportTransitions(
  db: SosokDB,
  previous: readonly ReportState[],
  current: readonly ReportState[],
  at: number,
) {
  const prior = new Map(previous.map((report) => [report.id, report.progress]));
  const keys = current.map((report) => reportActivityKey(report.id));
  const activity = await db.meta.bulkGet(keys);
  const updates: { key: string; value: ReportActivity }[] = [];
  current.forEach((report, index) => {
    const before = activity[index]?.value as ReportActivity | undefined;
    const reached = before?.reached;
    const next: ReportActivity = {
      ...before,
      reached: shownProgress(report.progress, reached),
    };
    const was = prior.get(report.id);
    if (
      was !== undefined &&
      toUiProgress(shownProgress(was, reached)) !== toUiProgress(next.reached!)
    ) {
      next.statusAt = at;
    }
    if (next.reached !== reached || next.statusAt !== before?.statusAt) {
      updates.push({ key: keys[index]!, value: next });
    }
  });
  if (updates.length > 0) await db.meta.bulkPut(updates);
}

export async function hideReport(db: SosokDB, deviceId: string, reportId: string) {
  await db.transaction('rw', [db.reports, db.meta], async () => {
    if ((await db.reports.get(reportId))?.deviceId !== deviceId) return;
    const key = reportActivityKey(reportId);
    const activity = await db.getMeta<ReportActivity>(key);
    await db.setMeta(key, { ...activity, hidden: true });
  });
}
