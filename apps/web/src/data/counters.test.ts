import { describe, expect, it } from 'vitest';
import { formatHlc, materialize, type Op } from '@sosok/shared';
import { counterMerges, counterOpIds } from './counters.js';

function occupancy(opId: string, deviceId: string, delta: number, wall: number): Op {
  return {
    opId,
    hlc: formatHlc({ wall, counter: 0, deviceId }),
    deviceId,
    entity: 'resource',
    entityId: 'osm:node/1',
    field: 'occupancy',
    kind: 'counter',
    value: delta,
    priority: 2,
  };
}

describe('counterMerges', () => {
  const ops = [
    occupancy('o1', 'dev-a', 5, 1000),
    occupancy('o2', 'dev-b', 3, 2000),
    occupancy('o3', 'dev-b', 2, 3000),
  ];
  const records = [...materialize(ops).values()];
  const author = new Map(ops.map((o) => [o.opId, o.deviceId]));

  it('sums per device and in total', () => {
    expect(counterOpIds(records).sort()).toEqual(['o1', 'o2', 'o3']);
    expect(counterMerges(records, (id) => author.get(id))).toEqual([
      {
        entity: 'resource',
        entityId: 'osm:node/1',
        field: 'occupancy',
        total: 10,
        byDevice: [
          { deviceId: 'dev-a', delta: 5 },
          { deviceId: 'dev-b', delta: 5 },
        ],
        updatedHlc: ops[2]!.hlc,
      },
    ]);
  });

  it('skips counters changed by a single device', () => {
    const single = [...materialize([ops[0]!]).values()];
    expect(counterMerges(single, (id) => author.get(id))).toEqual([]);
  });
});
