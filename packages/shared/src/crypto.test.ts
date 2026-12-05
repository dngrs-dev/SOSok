import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  deviceIdFromPublicKey,
  deviceKeysFromSeed,
  fromBase64,
  generateDeviceKeys,
  signBroadcast,
  signOp,
  toBase64,
  verifyBroadcast,
  verifyOp,
} from './crypto.js';
import { formatHlc } from './hlc.js';
import { deviceIdSchema } from './schemas.js';
import type { Op } from './types.js';
import { validateOp } from './validate.js';

const keys = deviceKeysFromSeed(new Uint8Array(32).fill(7));
const deviceId = deviceIdFromPublicKey(keys.publicKey);

function op(): Op {
  return {
    opId: 'op-1',
    hlc: formatHlc({ wall: 1, counter: 0, deviceId }),
    deviceId,
    entity: 'task',
    entityId: 't',
    kind: 'lww',
    value: { title: 'Bring water', priority: 2, incidentId: 'inc-1' },
    priority: 1,
  };
}

describe('base64 and canonical json', () => {
  it('round-trips bytes', () => {
    const bytes = new Uint8Array([0, 1, 250, 255, 128]);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });

  it('sorts keys recursively and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: undefined, c: [3, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[3,{"y":2,"z":1}]},"b":1}',
    );
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson('x')).toBe('"x"');
  });
});

describe('device identity', () => {
  it('derives a stable, schema-valid deviceId from the public key', () => {
    expect(deviceId).toHaveLength(16);
    expect(deviceIdSchema.safeParse(deviceId).success).toBe(true);
    expect(deviceIdFromPublicKey(keys.publicKey)).toBe(deviceId);
    expect(deviceIdFromPublicKey(generateDeviceKeys().publicKey)).not.toBe(deviceId);
  });
});

describe('op signatures', () => {
  it('verify a signed op and keep it valid for validateOp', () => {
    const signed = signOp(op(), keys);
    expect(verifyOp(signed, keys.publicKey)).toBe(true);
    expect(validateOp(signed)).toBeNull();
  });

  it('do not depend on key order', () => {
    const signed = signOp(op(), keys);
    const reordered = JSON.parse(
      JSON.stringify({
        ...signed,
        value: { incidentId: 'inc-1', priority: 2, title: 'Bring water' },
      }),
    );
    expect(verifyOp(reordered, keys.publicKey)).toBe(true);
  });

  it('reject tampering, missing signatures and foreign keys', () => {
    const signed = signOp(op(), keys);
    expect(verifyOp({ ...signed, value: 'changed' }, keys.publicKey)).toBe(false);
    expect(verifyOp(op(), keys.publicKey)).toBe(false);
    expect(verifyOp(signed, generateDeviceKeys().publicKey)).toBe(false);
    expect(verifyOp({ ...signed, sig: 'garbage' }, keys.publicKey)).toBe(false);
  });
});

describe('broadcast signatures', () => {
  it('verify with the HQ key and reject forged packets', () => {
    const hq = generateDeviceKeys();
    const b = signBroadcast(
      { id: 'b1', seq: 1, kind: 'alert', payload: { text: 'Woda wróciła' } },
      hq,
    );
    expect(verifyBroadcast(b, hq.publicKey)).toBe(true);
    expect(verifyBroadcast({ ...b, payload: { text: 'fake' } }, hq.publicKey)).toBe(false);
    expect(verifyBroadcast(b, keys.publicKey)).toBe(false);
  });
});
