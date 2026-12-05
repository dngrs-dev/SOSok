const categories = [
  'sos_medical', 'sos_trapped', 'fire', 'flood', 'blocked_road',
  'no_water', 'no_power', 'building_damage', 'resource_status', 'other',
] as const
const statuses = ['ok', 'queue', 'empty', 'closed', 'unknown'] as const
const prefix = 'SOS1:'
const epoch = Date.UTC(2026, 0, 1)
const fixedBytes = 21
const maxTextBytes = 95
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

// The subset of the M2 Report contract carried by SOS1.
export interface CompactReportInput {
  deviceId: string
  category: typeof categories[number]
  severity: 1 | 2 | 3
  lat: number
  lon: number
  createdHlc: string
  text?: string
  resourceId?: string
  resourceStatus?: typeof statuses[number]
}

export function encodeCompact(report: CompactReportInput, resources: readonly string[] = []) {
  const category = categories.indexOf(report.category)
  const wall = Number(/^(\d+):\d+:.+$/.exec(report.createdHlc)?.[1])
  const minutes = Math.floor((wall - epoch) / 60000)
  const text = encoder.encode(report.text ?? '')
  if (category < 0 || ![1, 2, 3].includes(report.severity) ||
      !Number.isFinite(report.lat) || Math.abs(report.lat) > 90 ||
      !Number.isFinite(report.lon) || Math.abs(report.lon) > 180 ||
      !Number.isInteger(minutes) || minutes < 0 || minutes > 0xffffffff ||
      !report.deviceId || text.length > maxTextBytes) {
    throw new RangeError('Invalid SOS1 report')
  }
  const resource = report.resourceId === undefined ? 0 : resources.indexOf(report.resourceId) + 1
  const status = report.resourceStatus === undefined ? 0 : statuses.indexOf(report.resourceStatus) + 1
  if (resource > 0xfff || (report.resourceId !== undefined && !resource) ||
      (report.resourceStatus !== undefined && (!status || !resource))) {
    throw new RangeError('Invalid SOS1 resource')
  }

  let device = 0x811c9dc5
  for (const byte of encoder.encode(report.deviceId)) device = Math.imul(device ^ byte, 0x01000193)
  const bytes = new Uint8Array(fixedBytes + text.length)
  const view = new DataView(bytes.buffer)
  bytes.set([1, category, report.severity])
  view.setInt32(3, Math.round(report.lat * 1e5))
  view.setInt32(7, Math.round(report.lon * 1e5))
  view.setUint32(11, minutes)
  view.setUint32(15, device)
  view.setUint16(19, (resource << 3) | status)
  bytes.set(text, fixedBytes)
  return prefix + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function readBytes(message: string) {
  const body = message.slice(prefix.length)
  if (!message.startsWith(prefix) || message.length > 160 || !/^[A-Za-z0-9_-]+$/.test(body)) {
    throw new RangeError('Invalid SOS1 envelope')
  }
  const binary = atob(body.replace(/-/g, '+').replace(/_/g, '/'))
  if (binary.length < fixedBytes || binary.length > fixedBytes + maxTextBytes ||
      btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== body) {
    throw new RangeError('Invalid SOS1 payload')
  }
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

export function compactByteLength(message: string) {
  return readBytes(message).length
}

export function decodeCompact(message: string, resources: readonly string[] = []) {
  const bytes = readBytes(message)
  const view = new DataView(bytes.buffer)
  const category = categories[bytes[1]]
  const severity = bytes[2]
  const lat = view.getInt32(3) / 1e5
  const lon = view.getInt32(7) / 1e5
  const wall = epoch + view.getUint32(11) * 60000
  const deviceId = 'sms-' + view.getUint32(15).toString(16).padStart(8, '0')
  const resource = view.getUint16(19)
  const index = resource >> 3
  const status = resource & 7
  if (bytes[0] !== 1 || !category || (severity !== 1 && severity !== 2 && severity !== 3) ||
      Math.abs(lat) > 90 || Math.abs(lon) > 180 || index > 0xfff ||
      (index && !resources[index - 1]) || (status && (!index || !statuses[status - 1]))) {
    throw new RangeError('Invalid SOS1 fields')
  }
  return {
    id: message,
    category, severity, lat, lon, deviceId,
    createdHlc: `${wall}:0:${deviceId}`,
    channel: 'sms' as const,
    ...(index ? { resourceId: resources[index - 1] } : {}),
    ...(status ? { resourceStatus: statuses[status - 1] } : {}),
    ...(bytes.length > fixedBytes ? { text: decoder.decode(bytes.subarray(fixedBytes)) } : {}),
  }
}
