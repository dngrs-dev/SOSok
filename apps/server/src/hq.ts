/**
 * HQ identity: the server's own Ed25519 key and HLC clock.
 *
 * Server-side producers (verification worker → incidents, SMS intake →
 * reports, staff broadcasts) create ops through `hq.commit`, so they are
 * signed, ordered after everything the server has seen and synced to phones
 * like any other op. Phones pin `GET /api/hq` to verify broadcasts.
 */
import {
  type Broadcast,
  type BroadcastKind,
  type DeviceKeys,
  deviceIdFromPublicKey,
  deviceKeysFromSeed,
  fromBase64,
  generateDeviceKeys,
  HlcClock,
  type Op,
  type OpContext,
  signBroadcast,
  signOp,
} from '@sosok/shared';
import { ulid } from 'ulid';
import type { IngestResult, OpStore } from './store.js';

const META_KEYS = 'hq.keys';
const META_HLC = 'hq.hlc';

export class Hq {
  readonly keys: DeviceKeys;
  readonly deviceId: string;
  private readonly clock: HlcClock;

  /**
   * @param seed optional base64 32-byte seed (env `HQ_SEED`) so the HQ key
   *   survives a fresh database; otherwise a key is generated once and kept.
   */
  constructor(
    private readonly store: OpStore,
    seed?: string,
    now: () => number = Date.now,
  ) {
    let keys = seed ? deviceKeysFromSeed(fromBase64(seed)) : store.getMeta<DeviceKeys>(META_KEYS);
    if (!keys) {
      keys = generateDeviceKeys();
      store.setMeta(META_KEYS, keys);
    }
    this.keys = keys;
    this.deviceId = deviceIdFromPublicKey(keys.publicKey);
    this.clock = new HlcClock(this.deviceId, store.getMeta<string>(META_HLC), now);
    store.touchDevice(this.deviceId, keys.publicKey);
    // Stay ahead of every op the server stores, so HQ decisions are "later".
    store.onOpsAdded((ops) => {
      for (const op of ops) if (op.deviceId !== this.deviceId) this.clock.receive(op.hlc);
    });
  }

  get publicKey(): string {
    return this.keys.publicKey;
  }

  /** Context for the op factories in `@sosok/shared` (`putOp`, …). */
  opContext(): OpContext {
    return { deviceId: this.deviceId, nextHlc: () => this.clock.next() };
  }

  /** Sign ops created with `opContext()` and store them (they sync to phones). */
  commit(ops: readonly Op[]): IngestResult {
    const signed = ops.map((op) => signOp(op, this.keys));
    const result = this.store.ingest(signed);
    this.store.setMeta(META_HLC, this.clock.current());
    return result;
  }

  /** Create and store a signed staff announcement. */
  broadcast(kind: BroadcastKind, payload: unknown): Broadcast {
    return this.store.addBroadcast((seq) =>
      signBroadcast({ id: ulid(), seq, kind, payload }, this.keys),
    );
  }
}
