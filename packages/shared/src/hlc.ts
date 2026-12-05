/**
 * Hybrid Logical Clock (Kulkarni et al.).
 *
 * Serialised as `wallMs:counter:deviceId` with fixed-width, zero-padded
 * numbers (`001764940800000:00003:dev-abcd`), so plain string comparison
 * gives the same order as `compareHlc`. The deviceId suffix makes every
 * timestamp unique and breaks ties deterministically (higher deviceId wins).
 */

export const HLC_WALL_DIGITS = 15;
export const HLC_COUNTER_DIGITS = 5;
export const HLC_COUNTER_MAX = 10 ** HLC_COUNTER_DIGITS - 1;
/**
 * Remote wall clocks further ahead of ours than this are not trusted (a phone
 * with a wrong date must not drag every clock in the network into the future).
 */
export const HLC_MAX_DRIFT_MS = 24 * 60 * 60 * 1000;

export interface Hlc {
  wall: number;
  counter: number;
  deviceId: string;
}

export function formatHlc(hlc: Hlc): string {
  if (!Number.isSafeInteger(hlc.wall) || hlc.wall < 0) throw new RangeError('invalid hlc wall');
  if (!Number.isInteger(hlc.counter) || hlc.counter < 0 || hlc.counter > HLC_COUNTER_MAX) {
    throw new RangeError('invalid hlc counter');
  }
  if (!hlc.deviceId || hlc.deviceId.includes(':')) throw new RangeError('invalid hlc deviceId');
  return `${String(hlc.wall).padStart(HLC_WALL_DIGITS, '0')}:${String(hlc.counter).padStart(
    HLC_COUNTER_DIGITS,
    '0',
  )}:${hlc.deviceId}`;
}

export function parseHlc(value: string): Hlc {
  const first = value.indexOf(':');
  const second = value.indexOf(':', first + 1);
  if (first < 0 || second < 0) throw new SyntaxError(`invalid hlc: ${value}`);
  const wall = Number(value.slice(0, first));
  const counter = Number(value.slice(first + 1, second));
  const deviceId = value.slice(second + 1);
  if (!Number.isSafeInteger(wall) || !Number.isInteger(counter) || !deviceId) {
    throw new SyntaxError(`invalid hlc: ${value}`);
  }
  return { wall, counter, deviceId };
}

/** Total order: wall, then counter, then deviceId. Returns -1, 0 or 1. */
export function compareHlc(a: string | Hlc, b: string | Hlc): -1 | 0 | 1 {
  const x = typeof a === 'string' ? parseHlc(a) : a;
  const y = typeof b === 'string' ? parseHlc(b) : b;
  if (x.wall !== y.wall) return x.wall < y.wall ? -1 : 1;
  if (x.counter !== y.counter) return x.counter < y.counter ? -1 : 1;
  if (x.deviceId !== y.deviceId) return x.deviceId < y.deviceId ? -1 : 1;
  return 0;
}

/** Larger of two HLC strings (by `compareHlc`). */
export function maxHlc(a: string, b: string): string {
  return compareHlc(a, b) >= 0 ? a : b;
}

/** A zero clock for a device (before any event). */
export function initHlc(deviceId: string): Hlc {
  return { wall: 0, counter: 0, deviceId };
}

function normalise(wall: number, counter: number, deviceId: string): Hlc {
  // Counter overflow (≥ 100k events within one ms): borrow the next millisecond.
  if (counter > HLC_COUNTER_MAX) return { wall: wall + 1, counter: 0, deviceId };
  return { wall, counter, deviceId };
}

/** Advance the clock for a local event (creating an op). */
export function tickHlc(local: Hlc, now: number): Hlc {
  const wall = Math.max(local.wall, Math.floor(now));
  const counter = wall === local.wall ? local.counter + 1 : 0;
  return normalise(wall, counter, local.deviceId);
}

/**
 * Merge a remote timestamp into the local clock (on receiving an op), so the
 * next local event is ordered after everything we have seen.
 */
export function receiveHlc(local: Hlc, remote: string | Hlc, now: number): Hlc {
  const r = typeof remote === 'string' ? parseHlc(remote) : remote;
  const physical = Math.floor(now);
  // Ignore remote clocks that are implausibly far in the future.
  const remoteWall = r.wall - physical > HLC_MAX_DRIFT_MS ? Number.NEGATIVE_INFINITY : r.wall;
  const wall = Math.max(local.wall, remoteWall, physical);
  let counter: number;
  if (wall === local.wall && wall === remoteWall) counter = Math.max(local.counter, r.counter) + 1;
  else if (wall === local.wall) counter = local.counter + 1;
  else if (wall === remoteWall) counter = r.counter + 1;
  else counter = 0;
  return normalise(wall, counter, local.deviceId);
}

/**
 * Small stateful wrapper for app code. `now` is injectable for tests and for
 * the conflict demo.
 */
export class HlcClock {
  private state: Hlc;

  constructor(
    deviceId: string,
    last?: string,
    private readonly now: () => number = Date.now,
  ) {
    this.state = last ? { ...parseHlc(last), deviceId } : initHlc(deviceId);
  }

  /** New timestamp for a local event. */
  next(): string {
    this.state = tickHlc(this.state, this.now());
    return formatHlc(this.state);
  }

  /** Observe a timestamp from another device. */
  receive(remote: string): void {
    this.state = receiveHlc(this.state, remote, this.now());
  }

  /** Last issued/observed timestamp, to persist between sessions. */
  current(): string {
    return formatHlc(this.state);
  }
}
