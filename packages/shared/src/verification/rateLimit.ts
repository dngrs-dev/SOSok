import type { Report } from '../types.js';
import { orderedReports, reportTime } from './cluster.js';

const WINDOW_MS = 10 * 60_000;

/**
 * Anti-spam (PLAN.md F6): more than 8 regular reports per 10 minutes from one
 * device are dropped and the device is marked as spam. SOS reports are never
 * dropped (a real emergency may be reported again and again); a device that
 * sends more than 3 SOS in 10 minutes is only marked as spam, which lowers
 * the credibility of its incidents.
 */
export function limitReports(reports: readonly Report[]): {
  accepted: Report[];
  limited: Report[];
  spammedDevices: Set<string>;
} {
  const accepted: Report[] = [];
  const limited: Report[] = [];
  const spammedDevices = new Set<string>();
  const regular = new Map<string, number[]>();
  const urgent = new Map<string, number[]>();

  for (const report of orderedReports(reports)) {
    const isUrgent = report.category === 'sos_medical' || report.category === 'sos_trapped';
    const windows = isUrgent ? urgent : regular;
    const window = windows.get(report.deviceId) ?? [];
    const time = reportTime(report);
    while (window.length > 0 && (window[0] ?? Infinity) <= time - WINDOW_MS) window.shift();

    if (window.length >= (isUrgent ? 3 : 8)) {
      spammedDevices.add(report.deviceId);
      if (!isUrgent) {
        limited.push(report);
        continue;
      }
    }

    window.push(time);
    windows.set(report.deviceId, window);
    accepted.push(report);
  }

  return { accepted, limited, spammedDevices };
}
