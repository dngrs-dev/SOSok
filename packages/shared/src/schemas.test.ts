import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import {
  hlcSchema,
  incidentSchema,
  opSchema,
  reportSchema,
  resourceSchema,
  syncRequestSchema,
  taskSchema,
} from './schemas.js';
import type { Incident, Op, Report, Resource, Task } from './types.js';

const hlc = '001764940800000:00000:dev-abcd';

const report: Report = {
  id: '01JF0000000000000000000000',
  deviceId: 'dev-abcd',
  category: 'no_water',
  severity: 2,
  lat: 52.2,
  lon: 21.0,
  createdHlc: hlc,
  channel: 'net',
};

describe('schemas', () => {
  it('match the TypeScript contracts', () => {
    expectTypeOf<z.infer<typeof resourceSchema>>().toEqualTypeOf<Resource>();
    expectTypeOf<z.infer<typeof reportSchema>>().toEqualTypeOf<Report>();
    expectTypeOf<z.infer<typeof incidentSchema>>().toEqualTypeOf<Incident>();
    expectTypeOf<z.infer<typeof taskSchema>>().toEqualTypeOf<Task>();
    expectTypeOf<z.infer<typeof opSchema>>().toMatchTypeOf<Op>();
  });

  it('accept a valid report and reject oversized text', () => {
    expect(reportSchema.safeParse(report).success).toBe(true);
    expect(reportSchema.safeParse({ ...report, text: 'x'.repeat(141) }).success).toBe(false);
  });

  it('validate hlc format', () => {
    expect(hlcSchema.safeParse(hlc).success).toBe(true);
    expect(hlcSchema.safeParse('123:0:dev').success).toBe(false);
  });

  it('validate a sync request with ops', () => {
    const op: Op = {
      opId: '01JF0000000000000000000001',
      hlc,
      deviceId: 'dev-abcd',
      entity: 'report',
      entityId: report.id,
      kind: 'append',
      value: report,
      priority: 1,
    };
    expect(
      syncRequestSchema.safeParse({ deviceId: 'dev-abcd', cursor: 0, ops: [op] }).success,
    ).toBe(true);
    expect(syncRequestSchema.safeParse({ deviceId: 'dev-abcd', cursor: -1, ops: [] }).success).toBe(
      false,
    );
  });
});
