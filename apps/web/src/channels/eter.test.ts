import { describe, expect, it } from 'vitest';
import { decodeEter, encodeEter, generateDeviceKeys } from '@sosok/shared';
import { createSoundDecoder, packetToSamples, shouldListen, vibrationFor } from './eter';

const hq = generateDeviceKeys();
const RATE = 48_000;

/** Feeds samples to the decoder in microphone-sized chunks. */
function hear(decode: (chunk: Float32Array) => Uint8Array | undefined, samples: Float32Array) {
  const silence = new Float32Array(RATE / 2);
  const all = new Float32Array(silence.length * 2 + samples.length);
  all.set(silence);
  all.set(samples, silence.length);
  for (let i = 0; i < all.length; i += 1024) {
    const packet = decode(all.subarray(i, i + 1024));
    if (packet) return packet;
  }
  return undefined;
}

describe('Eter over sound (ggwave)', () => {
  it('hears a signed announcement and verifies it with the HQ key', async () => {
    const message = { seq: 3, kind: 'alert' as const, text: 'Woda wróciła: Puławska 120' };
    const packet = encodeEter(message, hq.secretKey);
    const samples = await packetToSamples(packet, RATE);
    const heard = hear(await createSoundDecoder(RATE), samples);
    expect(heard).toEqual(packet);
    expect(decodeEter(heard!, hq.publicKey)).toEqual(message);
  }, 30_000);

  it('a forged announcement sounds fine but is rejected', async () => {
    const forged = encodeEter(
      { seq: 3, kind: 'alert', text: 'Fałszywa ewakuacja' },
      generateDeviceKeys().secretKey,
    );
    const heard = hear(await createSoundDecoder(RATE), await packetToSamples(forged, RATE));
    expect(heard).toEqual(forged);
    expect(decodeEter(heard!, hq.publicKey)).toBeNull();
  }, 30_000);
});

describe('Eter listening in the app', () => {
  it('keeps the microphone open only with the setting on and the app on screen', () => {
    expect(shouldListen({ enabled: true, visible: true })).toBe(true);
    expect(shouldListen({ enabled: true, visible: false })).toBe(false);
    expect(shouldListen({ enabled: false, visible: true })).toBe(false);
  });

  it('vibrates long for warnings and briefly for other announcements', () => {
    const alert = vibrationFor('alert');
    expect(alert.reduce((a, b) => a + b, 0)).toBeGreaterThan(2000);
    expect(vibrationFor('info')).toEqual([300]);
    expect(vibrationFor('resource_update')).toEqual([300]);
  });
});
