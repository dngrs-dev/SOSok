import { compactByteLength, encodeCompact, type CompactReportInput } from '../../../../packages/shared/src/codec.ts'

export function prepareSms(
  report: CompactReportInput,
  number: string,
  platform: 'ios' | 'default',
  resources?: readonly string[],
) {
  if (!/^\+[1-9]\d{6,14}$/.test(number)) throw new RangeError('Invalid SMS destination')
  const message = encodeCompact(report, resources)
  // iOS uses an ampersand before the body when the recipient is present.
  const separator = platform === 'ios' ? '&' : '?'
  return {
    href: `sms:${number}${separator}body=${encodeURIComponent(message)}`,
    bytes: compactByteLength(message),
  }
}
