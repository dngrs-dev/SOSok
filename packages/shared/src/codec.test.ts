import { describe, expect, it } from 'vitest';
import {
  compactByteLength,
  compactDeviceId,
  type CompactReportInput,
  decodeCompact,
  dropSmsCopies,
  encodeCompact,
} from './codec.js';
import { formatHlc } from './hlc.js';
import { type DecodeCompact, type EncodeCompact, REPORT_CATEGORIES, type Report } from './types.js';
import { reportSchema } from './schemas.js';

const wall = Date.UTC(2026, 0, 1, 0, 7);
const report = {
  category: 'flood',
  severity: 3,
  lat: -52.123456,
  lon: 21.123456,
  deviceId: 'demo',
  createdHlc: formatHlc({ wall: wall + 1250, counter: 7, deviceId: 'demo' }),
} satisfies CompactReportInput;

describe('SOS1', () => {
  it('uses the pinned wire format and reports the binary size', () => {
    const message = encodeCompact(report);
    expect(message).toBe('SOS1:AQMD_7B3RgAgO1oAAAAHrv01NgAA');
    expect(compactByteLength(message)).toBe(21);
    expect(decodeCompact(message)).toEqual({
      category: 'flood',
      severity: 3,
      lat: -52.12346,
      lon: 21.12346,
      deviceId: 'sms-aefd3536',
      createdHlc: formatHlc({ wall, counter: 0, deviceId: 'sms-aefd3536' }),
      channel: 'sms',
    });
  });

  it('decodes into a valid report once the receiver gives it an id', () => {
    const decoded = decodeCompact(encodeCompact({ ...report, text: 'Zalana piwnica' }));
    expect(reportSchema.safeParse({ ...decoded, id: '01JTEST' }).success).toBe(true);
  });

  it('round-trips Polish text and indexed resource status', () => {
    const resources = ['osm:node/1', 'osm:node/2'];
    const details = {
      text: 'Woda już płynie 🫗',
      resourceId: resources[1],
      resourceStatus: 'ok',
    } as const;
    const message = encodeCompact({ ...report, ...details }, resources);
    expect(decodeCompact(message, resources)).toMatchObject(details);
    expect(() => decodeCompact(message, resources.slice(0, 1))).toThrow();
  });

  it('fits a single SMS at the UTF-8 byte limit', () => {
    const text = 'ą'.repeat(47) + 'x';
    const message = encodeCompact({ ...report, text });
    expect(message).toHaveLength(160);
    expect(decodeCompact(message).text).toBe(text);
    expect(() => encodeCompact({ ...report, text: text + 'ą' })).toThrow();
  });

  it('encodes every report category', () => {
    for (const category of REPORT_CATEGORIES) {
      expect(decodeCompact(encodeCompact({ ...report, category })).category).toBe(category);
    }
  });

  it('rejects malformed or out-of-range data', () => {
    const message = encodeCompact(report);
    for (const invalid of ['', message + '=', message.slice(0, -4), message.replace('AQ', 'Ag')]) {
      expect(() => decodeCompact(invalid)).toThrow();
    }
    expect(() => encodeCompact({ ...report, lat: 91 })).toThrow();
    expect(() => encodeCompact({ ...report, resourceId: 'missing' })).toThrow();
    expect(() => encodeCompact({ ...report, resourceStatus: 'closed' })).toThrow();
  });
});

describe('compactDeviceId', () => {
  it('maps a device to the id its SMS reports get, and keeps SMS ids', () => {
    expect(compactDeviceId('demo')).toBe('sms-aefd3536');
    expect(compactDeviceId('sms-aefd3536')).toBe('sms-aefd3536');
  });
});

describe('dropSmsCopies', () => {
  const original: Report = { ...report, id: 'r1', channel: 'net' };
  const smsCopy: Report = { ...decodeCompact(encodeCompact(original)), id: 'sms1' };
  const otherSms: Report = {
    ...decodeCompact(encodeCompact({ ...original, deviceId: 'someone-else' })),
    id: 'sms2',
  };

  it('drops the SMS copy of a report that also arrived online', () => {
    expect(dropSmsCopies([smsCopy, original, otherSms]).map((r) => r.id)).toEqual(['r1', 'sms2']);
  });

  it('keeps SMS reports while the original has not synced', () => {
    expect(dropSmsCopies([smsCopy, otherSms]).map((r) => r.id)).toEqual(['sms1', 'sms2']);
  });

  it('keeps a different report from the same phone', () => {
    const later: Report = {
      ...original,
      id: 'r2',
      createdHlc: formatHlc({ wall: wall + 5 * 60_000, counter: 0, deviceId: 'demo' }),
    };
    expect(dropSmsCopies([smsCopy, later]).map((r) => r.id)).toEqual(['sms1', 'r2']);
  });
});

it('matches the EncodeCompact / DecodeCompact contract types', () => {
  const encode: EncodeCompact = encodeCompact;
  const decode: DecodeCompact = decodeCompact;
  expect(typeof encode).toBe('function');
  expect(typeof decode).toBe('function');
});
