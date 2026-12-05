import { decodeCompact, formatHlc } from '@sosok/shared';
import { describe, expect, it } from 'vitest';
import { fitText, isSmsNumber, prepareSms, smsPlatform } from './sms';

const report = {
  deviceId: 'phone-1',
  category: 'no_water',
  severity: 2,
  lat: 52.2,
  lon: 21.01,
  createdHlc: formatHlc({ wall: Date.UTC(2026, 11, 5, 12), counter: 0, deviceId: 'phone-1' }),
} as const;

describe('prepareSms', () => {
  it('builds an sms: link with the SOS1 text and its size', () => {
    const sms = prepareSms(report, '+48123456789', 'default');
    expect(sms.bytes).toBe(21);
    expect(sms.href).toBe(`sms:+48123456789?body=${encodeURIComponent(sms.message)}`);
    expect(decodeCompact(sms.message).category).toBe('no_water');
  });

  it('uses the iOS separator', () => {
    expect(prepareSms(report, '+48123456789', 'ios').href).toMatch(/^sms:\+48123456789&body=/);
  });

  it('shortens long text to fit one SMS', () => {
    const sms = prepareSms(
      { ...report, text: 'Brak wody od rana. '.repeat(20) },
      '+48123456789',
      'default',
    );
    expect(sms.message.length).toBeLessThanOrEqual(160);
    expect(decodeCompact(sms.message).text).toMatch(/^Brak wody od rana\./);
  });

  it('leaves out a resource the HQ list does not know', () => {
    const sms = prepareSms(
      { ...report, category: 'resource_status', resourceId: 'user:1', resourceStatus: 'empty' },
      '+48123456789',
      'default',
      ['osm:node/1'],
    );
    expect(decodeCompact(sms.message, ['osm:node/1']).resourceId).toBeUndefined();
  });

  it('refuses a number that is not international', () => {
    expect(() => prepareSms(report, '123', 'default')).toThrow(RangeError);
  });
});

it('cuts text at whole characters', () => {
  expect(fitText('ąąą', 4)).toBe('ąą');
  expect(fitText('abc', 10)).toBe('abc');
});

it('recognises numbers and platforms', () => {
  expect(isSmsNumber('+48123456789')).toBe(true);
  expect(isSmsNumber('48123456789')).toBe(false);
  expect(smsPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe('ios');
  expect(smsPlatform('Mozilla/5.0 (Linux; Android 15)')).toBe('default');
});
