/**
 * "Send by SMS" (PLAN.md F5): the report as one SOS1 text, opened in the
 * phone's SMS app with the HQ gateway number prefilled.
 */
import {
  compactByteLength,
  COMPACT_MAX_TEXT_BYTES,
  type CompactReportInput,
  encodeCompact,
} from '@sosok/shared';

const encoder = new TextEncoder();

/** International number, e.g. +48123456789. */
export function isSmsNumber(number: string): boolean {
  return /^\+[1-9]\d{6,14}$/.test(number);
}

/** Cut text to whole characters that fit in `maxBytes` of UTF-8. */
export function fitText(text: string, maxBytes = COMPACT_MAX_TEXT_BYTES): string {
  if (encoder.encode(text).length <= maxBytes) return text;
  let out = '';
  for (const char of text) {
    if (encoder.encode(out + char).length > maxBytes) break;
    out += char;
  }
  return out.trimEnd();
}

export interface PreparedSms {
  message: string;
  /** Binary size ("your report weighs 21 bytes"). */
  bytes: number;
  href: string;
}

/**
 * Encode a report for SMS. Long text is shortened; a resource that is not in
 * the shared OSM list (added on site) is left out rather than failing.
 */
export function prepareSms(
  report: CompactReportInput,
  number: string,
  platform: 'ios' | 'default',
  resources: readonly string[] = [],
): PreparedSms {
  if (!isSmsNumber(number)) throw new RangeError('Invalid SMS destination');
  const input = { ...report, ...(report.text ? { text: fitText(report.text) } : {}) };
  let message: string;
  try {
    message = encodeCompact(input, resources);
  } catch {
    const { resourceId: _id, resourceStatus: _status, ...rest } = input;
    message = encodeCompact(rest, resources);
  }
  // iOS uses an ampersand before the body when the recipient is present.
  const separator = platform === 'ios' ? '&' : '?';
  return {
    message,
    bytes: compactByteLength(message),
    href: `sms:${number}${separator}body=${encodeURIComponent(message)}`,
  };
}

export function smsPlatform(userAgent: string): 'ios' | 'default' {
  return /iPad|iPhone|iPod/.test(userAgent) ? 'ios' : 'default';
}
