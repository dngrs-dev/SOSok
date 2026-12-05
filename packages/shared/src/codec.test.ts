import { describe, expect, it } from 'vitest'
import { compactByteLength, decodeCompact, encodeCompact, type CompactReportInput } from './codec.ts'

const wall = Date.UTC(2026, 0, 1, 0, 7)
const report = {
  category: 'flood', severity: 3, lat: -52.123456, lon: 21.123456,
  deviceId: 'demo', createdHlc: `${wall + 1250}:7:demo`,
} satisfies CompactReportInput

describe('SOS1', () => {
  it('uses the pinned wire format and reports the binary size', () => {
    const message = encodeCompact(report)
    expect(message).toBe('SOS1:AQMD_7B3RgAgO1oAAAAHrv01NgAA')
    expect(compactByteLength(message)).toBe(21)
    expect(decodeCompact(message)).toEqual({
      id: message, category: 'flood', severity: 3, lat: -52.12346, lon: 21.12346,
      deviceId: 'sms-aefd3536', createdHlc: `${wall}:0:sms-aefd3536`, channel: 'sms',
    })
  })

  it('round-trips Polish text and indexed resource status', () => {
    const resources = ['osm:node/1', 'osm:node/2']
    const details = { text: 'Woda już płynie 🫗', resourceId: resources[1], resourceStatus: 'ok' } as const
    const message = encodeCompact({ ...report, ...details }, resources)
    expect(decodeCompact(message, resources)).toMatchObject(details)
    expect(() => decodeCompact(message, resources.slice(0, 1))).toThrow()
  })

  it('fits a single SMS at the UTF-8 byte limit', () => {
    const text = 'ą'.repeat(47) + 'x'
    const message = encodeCompact({ ...report, text })
    expect(message).toHaveLength(160)
    expect(decodeCompact(message).text).toBe(text)
    expect(() => encodeCompact({ ...report, text: text + 'ą' })).toThrow()
  })

  it('rejects malformed or out-of-range data', () => {
    const message = encodeCompact(report)
    for (const invalid of ['', message + '=', message.slice(0, -4), message.replace('AQ', 'Ag')]) {
      expect(() => decodeCompact(invalid)).toThrow()
    }
    expect(() => encodeCompact({ ...report, lat: 91 })).toThrow()
    expect(() => encodeCompact({ ...report, resourceId: 'missing' })).toThrow()
    expect(() => encodeCompact({ ...report, resourceStatus: 'closed' })).toThrow()
  })
})
