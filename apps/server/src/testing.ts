/** Helpers for server tests. */
import { formatHlc, type Op, type Report } from '@sosok/shared';

export const T = 1_764_940_800_000;
let seq = 0;

export function report(deviceId: string, id: string, extra: Partial<Report> = {}): Report {
  return {
    id,
    deviceId,
    category: 'no_water',
    severity: 2,
    lat: 52.2,
    lon: 21,
    createdHlc: formatHlc({ wall: T, counter: 0, deviceId }),
    channel: 'net',
    ...extra,
  };
}

export function reportOp(deviceId: string, id: string, wall = T): Op {
  seq += 1;
  return {
    opId: `op-${deviceId}-${String(seq).padStart(6, '0')}`,
    hlc: formatHlc({ wall, counter: seq % 1000, deviceId }),
    deviceId,
    entity: 'report',
    entityId: id,
    kind: 'append',
    value: report(deviceId, id),
    priority: 2,
  };
}

export function statusOp(deviceId: string, resourceId: string, status: string, wall = T): Op {
  seq += 1;
  return {
    opId: `op-${deviceId}-${String(seq).padStart(6, '0')}`,
    hlc: formatHlc({ wall, counter: 0, deviceId }),
    deviceId,
    entity: 'resource',
    entityId: resourceId,
    field: 'status',
    kind: 'lww',
    value: status,
    priority: 1,
  };
}
