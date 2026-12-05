import { describe, expect, it } from 'vitest';
import { generateDeviceKeys } from './crypto.js';
import {
  decodeEter,
  encodeEter,
  ETER_MAX_PACKET_BYTES,
  ETER_MAX_TEXT_BYTES,
  truncateUtf8,
} from './eter.js';

const hq = generateDeviceKeys();

describe('Eter sound packet (PLAN.md F5)', () => {
  it('round-trips a signed announcement within the ggwave limit', () => {
    const message = {
      seq: 42,
      kind: 'resource_update' as const,
      text: 'Woda wróciła: Puławska 120',
    };
    const packet = encodeEter(message, hq.secretKey);
    expect(packet.length).toBeLessThanOrEqual(ETER_MAX_PACKET_BYTES);
    expect(decodeEter(packet, hq.publicKey)).toEqual(message);
  });

  it('cuts long Polish text at a character boundary', () => {
    const long = 'Uwaga! Zalanie piwnic, ewakuacja mieszkańców ulic Żółkiewskiego i Ząbkowskiej';
    const cut = truncateUtf8(long, ETER_MAX_TEXT_BYTES);
    expect(new TextEncoder().encode(cut).length).toBeLessThanOrEqual(ETER_MAX_TEXT_BYTES);
    expect(long.startsWith(cut)).toBe(true);
    const packet = encodeEter({ seq: 1, kind: 'alert', text: long }, hq.secretKey);
    expect(packet.length).toBeLessThanOrEqual(ETER_MAX_PACKET_BYTES);
    expect(decodeEter(packet, hq.publicKey)?.text).toBe(cut);
  });

  it('rejects forged, altered and damaged packets', () => {
    const packet = encodeEter({ seq: 7, kind: 'alert', text: 'Ewakuacja' }, hq.secretKey);
    // Signed by someone else.
    const forged = encodeEter(
      { seq: 7, kind: 'alert', text: 'Ewakuacja' },
      generateDeviceKeys().secretKey,
    );
    expect(decodeEter(forged, hq.publicKey)).toBeNull();
    // One changed letter of the text.
    const altered = packet.slice();
    altered[9] = altered[9]! ^ 1;
    expect(decodeEter(altered, hq.publicKey)).toBeNull();
    // Truncated or garbage.
    expect(decodeEter(packet.subarray(0, 40), hq.publicKey)).toBeNull();
    expect(decodeEter(new Uint8Array(80), hq.publicKey)).toBeNull();
  });
});
