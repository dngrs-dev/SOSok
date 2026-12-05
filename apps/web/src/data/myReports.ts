import {
  parseHlc,
  isPhotoOp,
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
      statusAt: local?.statusAt ?? parseHlc(report.createdHlc).wall,
      hidden: local?.hidden ?? false,
    };
  });
}

// Persist only visible status transitions. Call in the same transaction as the mutation.
export async function saveReportTransitions(
  db: SosokDB,
  previous: readonly ReportState[],
  current: readonly ReportState[],
  at: number,
) {
  const prior = new Map(previous.map((report) => [report.id, toUiProgress(report.progress)]));
  const keys = current
    .filter(
      (report) => prior.has(report.id) && prior.get(report.id) !== toUiProgress(report.progress),
    )
    .map((report) => reportActivityKey(report.id));
  const activity = await db.meta.bulkGet(keys);
  await db.meta.bulkPut(
    keys.map((key, index) => ({
      key,
      value: { ...(activity[index]?.value as ReportActivity | undefined), statusAt: at },
    })),
  );
}

export async function hideReport(db: SosokDB, deviceId: string, reportId: string) {
  await db.transaction('rw', [db.reports, db.meta], async () => {
    if ((await db.reports.get(reportId))?.deviceId !== deviceId) return;
    const key = reportActivityKey(reportId);
    const activity = await db.getMeta<ReportActivity>(key);
    await db.setMeta(key, { ...activity, hidden: true });
  });
}
