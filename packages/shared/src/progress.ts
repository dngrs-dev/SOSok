/**
 * "My reports" progress of a report, derived from local data:
 * queued → sent → verified → in_progress → resolved (or dismissed).
 */
import type { Incident, Task } from './types.js';

export const REPORT_PROGRESS = [
  'queued',
  'sent',
  'verified',
  'in_progress',
  'resolved',
  'dismissed',
] as const;
export type ReportProgress = (typeof REPORT_PROGRESS)[number];

export interface ReportProgressInput {
  /** The report's op is still waiting in the outbox. */
  queued: boolean;
  /** Incident that contains the report, if any. */
  incident?: Pick<Incident, 'status'>;
  /** Tasks created for that incident. */
  tasks?: readonly Pick<Task, 'state'>[];
}

export function reportProgress({
  queued,
  incident,
  tasks = [],
}: ReportProgressInput): ReportProgress {
  if (queued) return 'queued';
  if (!incident) return 'sent';
  if (incident.status === 'false_alarm') return 'dismissed';
  if (incident.status === 'resolved') return 'resolved';
  const active = tasks.filter((t) => t.state !== 'cancelled');
  if (active.length > 0 && active.every((t) => t.state === 'done')) return 'resolved';
  if (active.some((t) => t.state === 'taken' || t.state === 'done')) return 'in_progress';
  // Only a confirmed incident (score above 70% or a staff decision) counts as
  // verified; "probable" is still just reported.
  if (incident.status === 'confirmed') return 'verified';
  return 'sent';
}
