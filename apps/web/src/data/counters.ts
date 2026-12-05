/**
 * PN-counter breakdown for the conflicts demo screen: who contributed what to
 * a merged counter (e.g. two offline volunteers each adding people to the
 * same shelter: +5 and +5 → 10, not 5).
 */
import type { EntityKind, EntityRecord } from '@sosok/shared';

export interface CounterMerge {
  entity: EntityKind;
  entityId: string;
  field: string;
  total: number;
  /** Sum of deltas per device, largest contribution first. */
  byDevice: { deviceId: string; delta: number }[];
  /** HLC of the last change to the record. */
  updatedHlc: string;
}

/** opIds of every counter delta in the records (to look up their authors). */
export function counterOpIds(records: readonly EntityRecord[]): string[] {
  const ids: string[] = [];
  for (const r of records) {
    for (const f of Object.values(r.fields))
      if (f.k === 'counter') ids.push(...Object.keys(f.deltas));
  }
  return ids;
}

/**
 * Counters that merged changes from at least `minDevices` devices, newest
 * first. `deviceOf` maps an opId to its author; unknown ops are skipped.
 */
export function counterMerges(
  records: readonly EntityRecord[],
  deviceOf: (opId: string) => string | undefined,
  minDevices = 2,
): CounterMerge[] {
  const out: CounterMerge[] = [];
  for (const r of records) {
    for (const [field, f] of Object.entries(r.fields)) {
      if (f.k !== 'counter') continue;
      const perDevice = new Map<string, number>();
      let total = 0;
      for (const [opId, delta] of Object.entries(f.deltas)) {
        total += delta;
        const deviceId = deviceOf(opId);
        if (deviceId) perDevice.set(deviceId, (perDevice.get(deviceId) ?? 0) + delta);
      }
      if (perDevice.size < minDevices) continue;
      const byDevice = [...perDevice]
        .map(([deviceId, delta]) => ({ deviceId, delta }))
        .sort((a, b) => b.delta - a.delta || a.deviceId.localeCompare(b.deviceId));
      out.push({
        entity: r.entity,
        entityId: r.id,
        field,
        total,
        byDevice,
        updatedHlc: r.updatedHlc,
      });
    }
  }
  return out.sort((a, b) =>
    a.updatedHlc < b.updatedHlc ? 1 : a.updatedHlc > b.updatedHlc ? -1 : 0,
  );
}
