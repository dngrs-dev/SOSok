import { createHmac } from 'node:crypto'
import fastify from 'fastify'
import { afterEach, expect, it, vi } from 'vitest'
import { encodeCompact } from '../../../../packages/shared/src/codec.ts'
import { registerSmsInbound } from './inbound.ts'

const secret = 'fixture-gateway-key-without-any-live-access'
const app = fastify()
const importOps = vi.fn(async () => {})
app.register(registerSmsInbound, { secret, importOps })
app.post('/json', async request => request.body)
afterEach(() => app.close())

it('authenticates SMSGate, preserves ordinary JSON routes and assigns stable replay IDs', async () => {
  const message = encodeCompact({
    category: 'sos_medical', severity: 3, deviceId: 'fixture', lat: 52.22, lon: 21.01,
    createdHlc: `${Date.UTC(2026, 0, 2)}:0:fixture`,
  })
  const payload = JSON.stringify({ event: 'sms:received', payload: { sender: '+48123456789', message } })
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = createHmac('sha256', secret).update(payload).update(timestamp).digest('hex')
  const headers = { 'content-type': 'application/json', 'x-timestamp': timestamp, 'x-signature': signature }
  const opts = { method: 'POST' as const, url: '/api/sms/inbound', headers, payload }
  expect((await app.inject({ ...opts, payload: payload + ' ' })).statusCode).toBe(401)
  const first = await app.inject(opts)
  const replay = await app.inject(opts)
  expect(first.statusCode).toBe(200)
  expect(replay.json()).toEqual(first.json())
  const { id } = first.json()
  expect(id).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/)
  expect(importOps).toHaveBeenCalledTimes(2)
  expect(importOps).toHaveBeenCalledWith([expect.objectContaining({
    opId: id, entityId: id, entity: 'report', kind: 'append', priority: 0,
    value: expect.objectContaining({ id, channel: 'sms' }),
  })])
  const other = await app.inject({ method: 'POST', url: '/json', payload: { proof: 1 } })
  expect(other.json()).toEqual({ proof: 1 })
})
