import { describe, expect, it } from 'vitest';
import { formatHlc } from './hlc.js';
import {
  backoffDelay,
  jsonBytes,
  opsMissingFor,
  peerVectorOf,
  sortForSend,
  takeBatch,
} from './sync.js';
import type { Op, OpPriority } from './types.js';

let n = 0;
function op(deviceId: string, wall: number, priority: OpPriority = 2, size = 0): Op {
  n += 1;
  return {
    opId: `op-${String(n).padStart(4, '0')}`,
    hlc: formatHlc({ wall, counter: 0, deviceId }),
    deviceId,
    entity: 'task',
    entityId: 't',
    field: 'title',
    kind: 'lww',
    value: 'x'.repeat(size),
    priority,
  };
}

describe('sortForSend', () => {
  it('sends SOS first, then oldest first', () => {
    const a = op('dev-a', 3, 2);
    const b = op('dev-a', 1, 2);
    const sos = op('dev-a', 9, 0);
    expect(sortForSend([a, b, sos])).toEqual([sos, b, a]);
  });
});

describe('takeBatch', () => {
  it('fills a batch up to the byte limit in send order', () => {
    const ops = [op('dev-a', 1, 2, 100), op('dev-a', 2, 0, 100), op('dev-a', 3, 1, 100)];
    const one = jsonBytes(ops[0]);
    const batch = takeBatch(ops, 2 + one * 2 + 1);
    expect(batch.map((o) => o.priority)).toEqual([0, 1]);
    expect(jsonBytes(batch)).toBeLessThanOrEqual(2 + one * 2 + 1);
  });

  it('measures exactly like JSON.stringify of the batch', () => {
    const ops = [op('dev-a', 1, 2, 10), op('dev-a', 2, 2, 20)];
    expect(jsonBytes(takeBatch(ops, jsonBytes(ops)))).toBe(jsonBytes(ops));
    expect(takeBatch(ops, jsonBytes(ops) - 1)).toHaveLength(1);
  });

  it('always takes at least one op', () => {
    expect(takeBatch([op('dev-a', 1, 2, 5000)], 100)).toHaveLength(1);
    expect(takeBatch([], 100)).toEqual([]);
  });
});

describe('backoffDelay', () => {
  it('grows exponentially and is capped', () => {
    const max = () => 1;
    expect(backoffDelay(0, { random: max })).toBe(1000);
    expect(backoffDelay(3, { random: max })).toBe(8000);
    expect(backoffDelay(20, { random: max })).toBe(60_000);
    expect(backoffDelay(5, { random: () => 0 })).toBe(1000);
  });
});

describe('peer vectors', () => {
  it('tracks the highest hlc per device and exports only missing ops', () => {
    const a1 = op('dev-a', 1);
    const a2 = op('dev-a', 2);
    const b1 = op('dev-b', 1);
    const c1 = op('dev-c', 5, 0);
    const vector = peerVectorOf([a1, b1]);
    expect(vector).toEqual({ 'dev-a': a1.hlc, 'dev-b': b1.hlc });
    expect(opsMissingFor([a1, a2, b1, c1], vector)).toEqual([c1, a2]);
    expect(opsMissingFor([a1], {})).toEqual([a1]);
  });
});
