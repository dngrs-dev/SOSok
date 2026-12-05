import { describe, expect, it } from 'vitest';
import { formatHlc } from './hlc.js';
import type { Op, Report } from './types.js';
import { partitionValidOps, validateOp } from './validate.js';

const hlc = formatHlc({ wall: 1_764_940_800_000, counter: 0, deviceId: 'dev-a' });
const base = { opId: 'op-1', hlc, deviceId: 'dev-a', priority: 2 as const };
const report: Report = {
  id: 'rep-1',
  deviceId: 'dev-a',
  category: 'fire',
  severity: 2,
  lat: 52.2,
  lon: 21,
  createdHlc: hlc,
  channel: 'qr',
};

describe('validateOp', () => {
  it('accepts well-formed ops of every kind', () => {
    const ops: Op[] = [
      { ...base, entity: 'report', entityId: 'rep-1', kind: 'append', value: report },
      { ...base, entity: 'resource', entityId: 'r', field: 'status', kind: 'lww', value: 'ok' },
      {
        ...base,
        entity: 'resource',
        entityId: 'r',
        field: 'occupancy',
        kind: 'counter',
        value: -3,
      },
      {
        ...base,
        entity: 'resource',
        entityId: 'r',
        field: 'confirmations.ok',
        kind: 'gset',
        value: 'dev-a',
      },
      { ...base, entity: 'task', entityId: 't', field: 'state', kind: 'state', value: 'done' },
      {
        ...base,
        entity: 'task',
        entityId: 't',
        kind: 'lww',
        value: { title: 'x', priority: 1, state: 'open' },
      },
    ];
    for (const op of ops) expect(validateOp(op)).toBeNull();
  });

  it('rejects malformed envelopes and foreign hlc', () => {
    expect(validateOp({})).toBe('malformed op');
    expect(validateOp(null)).toBe('malformed op');
    const foreign = formatHlc({ wall: 1, counter: 0, deviceId: 'dev-b' });
    expect(
      validateOp({
        ...base,
        hlc: foreign,
        entity: 'task',
        entityId: 't',
        field: 'title',
        kind: 'lww',
        value: 'x',
      }),
    ).toMatch(/hlc/);
  });

  it('keeps reports append-only and owned by the sender', () => {
    expect(
      validateOp({ ...base, entity: 'report', entityId: 'rep-1', kind: 'lww', value: report }),
    ).toMatch(/append-only/);
    expect(
      validateOp({ ...base, entity: 'report', entityId: 'other', kind: 'append', value: report }),
    ).toMatch(/entityId/);
    expect(
      validateOp({
        ...base,
        entity: 'report',
        entityId: 'rep-1',
        kind: 'append',
        value: { ...report, deviceId: 'dev-z' },
      }),
    ).toMatch(/deviceId/);
    expect(
      validateOp({ ...base, entity: 'task', entityId: 't', kind: 'append', value: {} }),
    ).toMatch(/append/);
  });

  it('checks the merge rule and value type of each field', () => {
    expect(
      validateOp({
        ...base,
        entity: 'resource',
        entityId: 'r',
        field: 'status',
        kind: 'lww',
        value: 'bogus',
      }),
    ).toMatch(/invalid value/);
    expect(
      validateOp({
        ...base,
        entity: 'resource',
        entityId: 'r',
        field: 'occupancy',
        kind: 'lww',
        value: 1,
      }),
    ).toMatch(/counter/);
    expect(
      validateOp({
        ...base,
        entity: 'resource',
        entityId: 'r',
        field: 'occupancy',
        kind: 'counter',
        value: 0.5,
      }),
    ).toMatch(/integer/);
    expect(
      validateOp({
        ...base,
        entity: 'task',
        entityId: 't',
        field: 'state',
        kind: 'state',
        value: 'lost',
      }),
    ).toMatch(/invalid value/);
    expect(
      validateOp({ ...base, entity: 'task', entityId: 't', field: 'nope', kind: 'lww', value: 1 }),
    ).toMatch(/unknown field/);
    expect(
      validateOp({ ...base, entity: 'task', entityId: 't', field: 'id', kind: 'lww', value: 'x' }),
    ).toMatch(/read-only/);
    expect(validateOp({ ...base, entity: 'task', entityId: 't', kind: 'lww', value: [1] })).toMatch(
      /object/,
    );
    expect(
      validateOp({
        ...base,
        entity: 'task',
        entityId: 't',
        kind: 'lww',
        value: { priority: 'high' },
      }),
    ).toMatch(/priority/);
  });
});

describe('partitionValidOps', () => {
  it('splits valid ops from rejections with reasons', () => {
    const good: Op = {
      ...base,
      entity: 'task',
      entityId: 't',
      field: 'title',
      kind: 'lww',
      value: 'x',
    };
    const { valid, rejected } = partitionValidOps([good, { ...good, opId: 'bad', value: '' }, 42]);
    expect(valid).toEqual([good]);
    expect(rejected.map((r) => r.opId)).toEqual(['bad', '?']);
  });
});
