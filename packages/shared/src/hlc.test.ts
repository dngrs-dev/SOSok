import { describe, expect, it } from 'vitest';
import {
  HLC_COUNTER_MAX,
  HLC_MAX_DRIFT_MS,
  HlcClock,
  compareHlc,
  formatHlc,
  initHlc,
  maxHlc,
  parseHlc,
  receiveHlc,
  tickHlc,
} from './hlc.js';
import { hlcSchema } from './schemas.js';

const T = 1_764_940_800_000; // 2025-12-05

describe('formatHlc / parseHlc', () => {
  it('round-trips and pads to fixed width', () => {
    const s = formatHlc({ wall: T, counter: 3, deviceId: 'dev-a' });
    expect(s).toBe('001764940800000:00003:dev-a');
    expect(parseHlc(s)).toEqual({ wall: T, counter: 3, deviceId: 'dev-a' });
    expect(hlcSchema.safeParse(s).success).toBe(true);
  });

  it('rejects invalid input', () => {
    expect(() => parseHlc('nope')).toThrow();
    expect(() => formatHlc({ wall: -1, counter: 0, deviceId: 'dev-a' })).toThrow();
    expect(() => formatHlc({ wall: T, counter: HLC_COUNTER_MAX + 1, deviceId: 'dev-a' })).toThrow();
    expect(() => formatHlc({ wall: T, counter: 0, deviceId: 'a:b' })).toThrow();
  });
});

describe('compareHlc', () => {
  it('orders by wall, counter, then deviceId', () => {
    const a = formatHlc({ wall: T, counter: 0, deviceId: 'dev-a' });
    const b = formatHlc({ wall: T, counter: 0, deviceId: 'dev-b' });
    const c = formatHlc({ wall: T, counter: 1, deviceId: 'dev-a' });
    const d = formatHlc({ wall: T + 1, counter: 0, deviceId: 'dev-a' });
    expect(compareHlc(a, b)).toBe(-1);
    expect(compareHlc(b, c)).toBe(-1);
    expect(compareHlc(c, d)).toBe(-1);
    expect(compareHlc(d, a)).toBe(1);
    expect(compareHlc(a, a)).toBe(0);
    expect(maxHlc(a, d)).toBe(d);
  });

  it('agrees with plain string comparison', () => {
    const values = [
      { wall: 5, counter: 0, deviceId: 'dev-b' },
      { wall: 10, counter: 2, deviceId: 'dev-a' },
      { wall: 10, counter: 10, deviceId: 'dev-a' },
      { wall: 9, counter: 99, deviceId: 'dev-z' },
    ].map(formatHlc);
    const byString = [...values].sort();
    const byCompare = [...values].sort(compareHlc);
    expect(byCompare).toEqual(byString);
  });
});

describe('tickHlc', () => {
  it('uses physical time when it moves forward', () => {
    const h = tickHlc(initHlc('dev-a'), T);
    expect(h).toEqual({ wall: T, counter: 0, deviceId: 'dev-a' });
  });

  it('is monotonic when the clock stands still or goes back', () => {
    const h1 = tickHlc(initHlc('dev-a'), T);
    const h2 = tickHlc(h1, T);
    const h3 = tickHlc(h2, T - 5000);
    expect(compareHlc(h1, h2)).toBe(-1);
    expect(compareHlc(h2, h3)).toBe(-1);
    expect(h3).toEqual({ wall: T, counter: 2, deviceId: 'dev-a' });
  });

  it('borrows the next millisecond on counter overflow', () => {
    const h = tickHlc({ wall: T, counter: HLC_COUNTER_MAX, deviceId: 'dev-a' }, T);
    expect(h).toEqual({ wall: T + 1, counter: 0, deviceId: 'dev-a' });
  });
});

describe('receiveHlc', () => {
  it('moves past a remote clock that is ahead', () => {
    const local = { wall: T, counter: 4, deviceId: 'dev-a' };
    const remote = formatHlc({ wall: T + 1000, counter: 7, deviceId: 'dev-b' });
    const h = receiveHlc(local, remote, T);
    expect(h).toEqual({ wall: T + 1000, counter: 8, deviceId: 'dev-a' });
    expect(compareHlc(h, remote)).toBe(1);
  });

  it('takes the max counter when walls are equal', () => {
    const local = { wall: T, counter: 4, deviceId: 'dev-a' };
    const h = receiveHlc(local, { wall: T, counter: 9, deviceId: 'dev-b' }, T - 10);
    expect(h).toEqual({ wall: T, counter: 10, deviceId: 'dev-a' });
  });

  it('keeps local order when the remote is behind', () => {
    const local = { wall: T, counter: 4, deviceId: 'dev-a' };
    const h = receiveHlc(local, { wall: T - 100, counter: 50, deviceId: 'dev-b' }, T - 50);
    expect(h).toEqual({ wall: T, counter: 5, deviceId: 'dev-a' });
  });

  it('resets the counter when physical time is ahead of both', () => {
    const local = { wall: T, counter: 4, deviceId: 'dev-a' };
    const h = receiveHlc(local, { wall: T, counter: 9, deviceId: 'dev-b' }, T + 1);
    expect(h).toEqual({ wall: T + 1, counter: 0, deviceId: 'dev-a' });
  });

  it('ignores remote clocks too far in the future', () => {
    const local = { wall: T, counter: 0, deviceId: 'dev-a' };
    const far = { wall: T + HLC_MAX_DRIFT_MS + 1, counter: 0, deviceId: 'dev-b' };
    expect(receiveHlc(local, far, T).wall).toBe(T);
  });
});

describe('HlcClock', () => {
  it('issues strictly increasing timestamps and resumes from a saved value', () => {
    let now = T;
    const clock = new HlcClock('dev-a', undefined, () => now);
    const a = clock.next();
    const b = clock.next();
    clock.receive(formatHlc({ wall: T + 500, counter: 0, deviceId: 'dev-b' }));
    const c = clock.next();
    expect(compareHlc(a, b)).toBe(-1);
    expect(compareHlc(b, c)).toBe(-1);
    expect(parseHlc(c).wall).toBe(T + 500);

    now = T - 1000; // clock went back after restart
    const resumed = new HlcClock('dev-a', clock.current(), () => now);
    expect(compareHlc(c, resumed.next())).toBe(-1);
  });
});
