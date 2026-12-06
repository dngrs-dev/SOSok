import { describe, expect, it } from 'vitest';
import { generateDeviceKeys, signVolunteerPresence, verifyVolunteerPresence } from './crypto.js';
import { formatHlc } from './hlc.js';
import { volunteerPresenceSchema } from './schemas.js';
import {
  cleanVolunteerName,
  roundVolunteerCoord,
  shouldSendVolunteerLocation,
  VOLUNTEER_NAME_MAX,
} from './volunteer.js';

describe('cleanVolunteerName', () => {
  it('trims, collapses spaces and drops control characters', () => {
    expect(cleanVolunteerName('  Anna \n Nowak\u0007 ')).toBe('Anna Nowak');
    expect(cleanVolunteerName('   ')).toBeUndefined();
    expect(cleanVolunteerName(undefined)).toBeUndefined();
  });

  it('keeps at most 40 characters without splitting an emoji', () => {
    const name = cleanVolunteerName('ż'.repeat(39) + '🚒🚒');
    expect(Array.from(name!)).toHaveLength(VOLUNTEER_NAME_MAX);
    expect(name!.endsWith('🚒')).toBe(true);
  });
});

describe('volunteer location', () => {
  it('rounds to about 100 m', () => {
    expect(roundVolunteerCoord(52.193749)).toBe(52.194);
    expect(roundVolunteerCoord(21.03449)).toBe(21.034);
  });

  it('is sent again after moving 200 m or after 5 minutes', () => {
    const at = 1_000_000;
    const here = { lat: 52.2, lon: 21, at };
    expect(shouldSendVolunteerLocation(undefined, here, at)).toBe(true);
    expect(shouldSendVolunteerLocation(here, { lat: 52.201, lon: 21 }, at + 60_000)).toBe(false);
    expect(shouldSendVolunteerLocation(here, { lat: 52.202, lon: 21 }, at + 60_000)).toBe(true);
    expect(shouldSendVolunteerLocation(here, here, at + 5 * 60_000)).toBe(true);
  });
});

describe('signed presence with name and location', () => {
  it('signs every field, so HQ can trust them', () => {
    const keys = generateDeviceKeys();
    const hlc = formatHlc({ wall: 1, counter: 0, deviceId: 'vol1' });
    const presence = signVolunteerPresence(
      { hlc, available: true, lat: 52.194, lon: 21.034, name: 'Anna' },
      keys,
    );
    expect(verifyVolunteerPresence(presence, keys.publicKey)).toBe(true);
    expect(verifyVolunteerPresence({ ...presence, name: 'Bartek' }, keys.publicKey)).toBe(false);
    expect(verifyVolunteerPresence({ ...presence, lat: 52.3 }, keys.publicKey)).toBe(false);
    expect(volunteerPresenceSchema.safeParse(presence).success).toBe(true);
    expect(volunteerPresenceSchema.safeParse({ ...presence, name: 'x'.repeat(41) }).success).toBe(
      false,
    );
  });

  it('keeps the original signature of a presence without name or location', () => {
    const keys = generateDeviceKeys();
    const hlc = formatHlc({ wall: 1, counter: 0, deviceId: 'vol1' });
    const plain = signVolunteerPresence({ hlc, available: true }, keys);
    expect(verifyVolunteerPresence(plain, keys.publicKey)).toBe(true);
  });
});
