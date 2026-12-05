/**
 * SOS1: a report in one SMS (PLAN.md §5.4).
 *
 * [ver:1B][cat:1B][sev:1B][lat:int32 ×1e5][lon:int32 ×1e5]
 * [minutesSince2026:uint32][device:4B FNV-1a][reserved:1 bit|resIdx:12 bits|status:3 bits]
 * [text: UTF-8 ≤ 95 B]
 * → base64url with the prefix "SOS1:" (≤ 160 characters).
 *
 * Without text a report is 21 bytes (34 characters). The resource index points
 * into the ordered list of OSM resource ids from `poi.geojson`, which the
 * phone and the server both ship.
 */
import { formatHlc, parseHlc } from './hlc.js';
import type { Report, ReportCategory, ResourceStatus } from './types.js';

/** Wire order: never reorder, only append (old messages must still decode). */
const CATEGORIES = [
  'sos_medical',
  'sos_trapped',
  'fire',
  'flood',
  'blocked_road',
  'no_water',
  'no_power',
  'building_damage',
  'resource_status',
  'other',
  'need_water',
  'need_meds',
] as const satisfies readonly ReportCategory[];
const STATUSES = [
  'ok',
  'queue',
  'empty',
  'closed',
  'unknown',
] as const satisfies readonly ResourceStatus[];

export const COMPACT_PREFIX = 'SOS1:';
const VERSION = 1;
const EPOCH = Date.UTC(2026, 0, 1);
const MINUTE = 60_000;
const FIXED_BYTES = 21;
export const COMPACT_MAX_TEXT_BYTES = 95;
const SMS_MAX_CHARS = 160;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

/** The part of a `Report` that SOS1 carries. */
export type CompactReportInput = Pick<
  Report,
  'deviceId' | 'category' | 'severity' | 'lat' | 'lon' | 'createdHlc'
> &
  Partial<Pick<Report, 'text' | 'resourceId' | 'resourceStatus'>>;

/** A decoded SMS report; the receiver gives it an id. */
export type CompactReport = Omit<Report, 'id'>;

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (const byte of encoder.encode(text)) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
}

/**
 * The pseudo device id an SMS report gets: `sms-` + FNV-1a hash of the real
 * device id. The same phone's report that later syncs online can be matched.
 */
export function compactDeviceId(deviceId: string): string {
  if (/^sms-[0-9a-f]{8}$/.test(deviceId)) return deviceId;
  return 'sms-' + fnv1a(deviceId).toString(16).padStart(8, '0');
}

function wallOf(hlc: string): number {
  return parseHlc(hlc).wall;
}

export function encodeCompact(
  report: CompactReportInput,
  resources: readonly string[] = [],
): string {
  const category = CATEGORIES.indexOf(report.category as (typeof CATEGORIES)[number]);
  const minutes = Math.floor((wallOf(report.createdHlc) - EPOCH) / MINUTE);
  const text = encoder.encode(report.text ?? '');
  if (
    category < 0 ||
    ![1, 2, 3].includes(report.severity) ||
    !Number.isFinite(report.lat) ||
    Math.abs(report.lat) > 90 ||
    !Number.isFinite(report.lon) ||
    Math.abs(report.lon) > 180 ||
    !Number.isInteger(minutes) ||
    minutes < 0 ||
    minutes > 0xffffffff ||
    !report.deviceId ||
    text.length > COMPACT_MAX_TEXT_BYTES
  ) {
    throw new RangeError('Invalid SOS1 report');
  }
  const resource = report.resourceId === undefined ? 0 : resources.indexOf(report.resourceId) + 1;
  const status =
    report.resourceStatus === undefined
      ? 0
      : STATUSES.indexOf(report.resourceStatus as (typeof STATUSES)[number]) + 1;
  if (
    resource > 0xfff ||
    (report.resourceId !== undefined && !resource) ||
    (report.resourceStatus !== undefined && (!status || !resource))
  ) {
    throw new RangeError('Invalid SOS1 resource');
  }

  const bytes = new Uint8Array(FIXED_BYTES + text.length);
  const view = new DataView(bytes.buffer);
  bytes.set([VERSION, category, report.severity]);
  view.setInt32(3, Math.round(report.lat * 1e5));
  view.setInt32(7, Math.round(report.lon * 1e5));
  view.setUint32(11, minutes);
  view.setUint32(15, fnv1a(report.deviceId));
  view.setUint16(19, (resource << 3) | status);
  bytes.set(text, FIXED_BYTES);
  return COMPACT_PREFIX + base64url(bytes);
}

function readBytes(message: string): Uint8Array {
  const body = message.slice(COMPACT_PREFIX.length);
  if (
    !message.startsWith(COMPACT_PREFIX) ||
    message.length > SMS_MAX_CHARS ||
    !/^[A-Za-z0-9_-]+$/.test(body)
  ) {
    throw new RangeError('Invalid SOS1 envelope');
  }
  const binary = atob(body.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (
    bytes.length < FIXED_BYTES ||
    bytes.length > FIXED_BYTES + COMPACT_MAX_TEXT_BYTES ||
    base64url(bytes) !== body
  ) {
    throw new RangeError('Invalid SOS1 payload');
  }
  return bytes;
}

/** Binary size of an SOS1 message ("your report weighs 21 bytes"). */
export function compactByteLength(message: string): number {
  return readBytes(message).length;
}

export function decodeCompact(message: string, resources: readonly string[] = []): CompactReport {
  const bytes = readBytes(message);
  const view = new DataView(bytes.buffer);
  const category = CATEGORIES[bytes[1]!];
  const severity = bytes[2];
  const lat = view.getInt32(3) / 1e5;
  const lon = view.getInt32(7) / 1e5;
  const wall = EPOCH + view.getUint32(11) * MINUTE;
  const deviceId = 'sms-' + view.getUint32(15).toString(16).padStart(8, '0');
  const resource = view.getUint16(19);
  const index = resource >> 3;
  const status = resource & 7;
  const resourceId = index ? resources[index - 1] : undefined;
  const resourceStatus = status ? STATUSES[status - 1] : undefined;
  if (
    bytes[0] !== VERSION ||
    !category ||
    (severity !== 1 && severity !== 2 && severity !== 3) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    index > 0xfff ||
    (index && !resourceId) ||
    (status && (!index || !resourceStatus))
  ) {
    throw new RangeError('Invalid SOS1 fields');
  }
  return {
    category,
    severity,
    lat,
    lon,
    deviceId,
    createdHlc: formatHlc({ wall, counter: 0, deviceId }),
    channel: 'sms',
    ...(resourceId ? { resourceId } : {}),
    ...(resourceStatus ? { resourceStatus } : {}),
    ...(bytes.length > FIXED_BYTES ? { text: decoder.decode(bytes.subarray(FIXED_BYTES)) } : {}),
  };
}

/** What SOS1 keeps of a report: equal keys = the same report, sent twice. */
function compactKey(report: Pick<Report, 'deviceId' | 'category' | 'lat' | 'lon' | 'createdHlc'>) {
  const minute = Math.floor((wallOf(report.createdHlc) - EPOCH) / MINUTE);
  return [
    compactDeviceId(report.deviceId),
    report.category,
    minute,
    Math.round(report.lat * 1e5),
    Math.round(report.lon * 1e5),
  ].join(':');
}

/**
 * A phone that sent a report by SMS syncs the same report later. Drop the SMS
 * copy then, so one phone is not counted as two independent witnesses.
 */
export function dropSmsCopies<T extends Report>(reports: readonly T[]): T[] {
  const online = new Set<string>();
  for (const r of reports) {
    if (r.channel !== 'sms') {
      try {
        online.add(compactKey(r));
      } catch {
        // Malformed HLC: not something SOS1 could have encoded.
      }
    }
  }
  if (online.size === 0) return [...reports];
  return reports.filter((r) => {
    if (r.channel !== 'sms') return true;
    try {
      return !online.has(compactKey(r));
    } catch {
      return true;
    }
  });
}
