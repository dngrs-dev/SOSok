import type { ReportProgress } from '@/api';

/** Report lifecycle shown in "My reports" (PLAN.md F3). */
export const PROGRESS_STEPS: readonly ReportProgress[] = [
  'queued',
  'sent',
  'verified',
  'in_progress',
  'resolved',
];

export function progressIndex(p: ReportProgress): number {
  return PROGRESS_STEPS.indexOf(p);
}
