import { describe, expect, it } from 'vitest';
import { HlcClock } from './hlc.js';
import { materialize } from './merge.js';
import { isPhotoOp, reportOp, reportPhotoOp, type OpContext } from './ops.js';
import { projectReport } from './project.js';
import type { Report } from './types.js';
import { validateOp } from './validate.js';

const T = 1_764_940_800_000;
function ctx(deviceId: string): OpContext {
  const clock = new HlcClock(deviceId, undefined, () => T);
  let n = 0;
  return { deviceId, nextHlc: () => clock.next(), newId: () => `${deviceId}-${++n}` };
}

const author = ctx('dev-a');
const report: Report = {
  id: 'rep-1',
  deviceId: 'dev-a',
  category: 'flood',
  severity: 2,
  lat: 52.2,
  lon: 21,
  createdHlc: author.nextHlc(),
  channel: 'net',
};
const photo = 'data:image/jpeg;base64,AAAA';

describe('report photo as a separate op (PLAN.md F4)', () => {
  const reportOps = reportOp(author, report);
  const photoOp = reportPhotoOp(author, report.id, photo);

  it('is a valid priority-3 op on the report', () => {
    expect(validateOp(photoOp)).toBeNull();
    expect(photoOp.priority).toBe(3);
    expect(isPhotoOp(photoOp)).toBe(true);
    expect(isPhotoOp(reportOps)).toBe(false);
  });

  it('attaches the photo in any order', () => {
    for (const ops of [
      [reportOps, photoOp],
      [photoOp, reportOps],
      [photoOp, reportOps, photoOp],
    ]) {
      const r = projectReport(materialize(ops).get(`report/${report.id}`)!);
      expect(r).toEqual({ ...report, photoThumb: photo });
    }
  });

  it('ignores a photo from someone other than the author', () => {
    const other = reportPhotoOp(ctx('dev-b'), report.id, photo);
    const r = projectReport(materialize([reportOps, other]).get(`report/${report.id}`)!);
    expect(r?.photoThumb).toBeUndefined();
  });

  it('rejects photos over 10 KB and other fields on a report', () => {
    expect(validateOp({ ...photoOp, value: 'x'.repeat(20_000) })).toBe('invalid photo');
    expect(validateOp({ ...photoOp, field: 'text' })).toBe('reports are append-only');
  });
});
