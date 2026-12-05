import { describe, expect, it } from 'vitest';
import { reportProgress } from './progress.js';

describe('reportProgress', () => {
  it('follows queued → sent → verified → in_progress → resolved', () => {
    expect(reportProgress({ queued: true, incident: { status: 'confirmed' } })).toBe('queued');
    expect(reportProgress({ queued: false })).toBe('sent');
    expect(reportProgress({ queued: false, incident: { status: 'unverified' } })).toBe('sent');
    // "Probable" is only the automatic score: not yet a confirmation.
    expect(reportProgress({ queued: false, incident: { status: 'probable' } })).toBe('sent');
    expect(reportProgress({ queued: false, incident: { status: 'confirmed' } })).toBe('verified');
    expect(
      reportProgress({
        queued: false,
        incident: { status: 'confirmed' },
        tasks: [{ state: 'open' }],
      }),
    ).toBe('verified');
    expect(
      reportProgress({
        queued: false,
        incident: { status: 'confirmed' },
        tasks: [{ state: 'taken' }, { state: 'open' }],
      }),
    ).toBe('in_progress');
    expect(
      reportProgress({
        queued: false,
        incident: { status: 'confirmed' },
        tasks: [{ state: 'done' }, { state: 'cancelled' }],
      }),
    ).toBe('resolved');
    expect(reportProgress({ queued: false, incident: { status: 'resolved' } })).toBe('resolved');
  });

  it('marks false alarms as dismissed', () => {
    expect(
      reportProgress({
        queued: false,
        incident: { status: 'false_alarm' },
        tasks: [{ state: 'taken' }],
      }),
    ).toBe('dismissed');
  });
});
