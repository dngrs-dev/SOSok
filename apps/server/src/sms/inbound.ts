import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { decodeCompact } from '../../../../packages/shared/src/codec.ts'

function reportId(message: string, wall: number) {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  const hash = createHash('sha256').update(message).digest('hex').slice(0, 20)
  let bits = (BigInt(wall) << 80n) | BigInt('0x' + hash)
  let id = ''
  for (let i = 0; i < 26; i++) {
    id = alphabet[Number(bits & 31n)] + id
    bits >>= 5n
  }
  return id
}

type SmsReport = ReturnType<typeof decodeCompact>
export interface SmsOperation {
  opId: string
  hlc: string
  deviceId: string
  entity: 'report'
  entityId: string
  kind: 'append'
  value: SmsReport
  priority: 0 | 1 | 2
}

interface Options {
  secret: string
  resources?: readonly string[]
  importOps: (ops: SmsOperation[]) => Promise<unknown>
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

export async function registerSmsInbound(server: FastifyInstance, options: Options) {
  if (!options.secret) throw new RangeError('SMS webhook signing key is required')
  // Register this plugin in its own Fastify scope so other JSON routes keep their parser.
  server.removeContentTypeParser('application/json')
  server.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body)
  })
  server.post('/api/sms/inbound', { bodyLimit: 4096 }, async (request, reply) => {
    const raw = request.body
    const timestamp = request.headers['x-timestamp']
    const signature = request.headers['x-signature']
    if (!Buffer.isBuffer(raw) || typeof timestamp !== 'string' || !/^\d{10}$/.test(timestamp) ||
        Math.abs(Date.now() - Number(timestamp) * 1000) > 5 * 60000 ||
        typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature)) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    const expected = createHmac('sha256', options.secret).update(raw).update(timestamp).digest()
    if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
    let body
    try {
      body = record(JSON.parse(raw.toString('utf8')))
    } catch {
      return reply.code(400).send({ error: 'invalid_webhook' })
    }
    if (body.event !== undefined && body.event !== 'sms:received') {
      return reply.code(200).send({ ignored: true })
    }
    const payload = body.event === 'sms:received' ? record(body.payload) : body
    const sender = payload.sender ?? payload.phoneNumber ?? payload.from
    const message = payload.message
    if (typeof sender !== 'string' || !sender || typeof message !== 'string') {
      return reply.code(400).send({ error: 'invalid_webhook' })
    }
    if (body.event === 'sms:received' && !message.startsWith('SOS1:')) {
      return reply.code(200).send({ ignored: true })
    }
    let report
    try {
      report = decodeCompact(message, options.resources)
    } catch {
      return reply.code(400).send({ error: 'invalid_report' })
    }
    const wall = Number(report.createdHlc.split(':', 1)[0])
    if (wall > Date.now() + 5 * 60000) {
      return reply.code(400).send({ error: 'invalid_report_time' })
    }
    const id = reportId(message, wall)
    await options.importOps([{
      opId: id,
      hlc: report.createdHlc,
      deviceId: report.deviceId,
      entity: 'report',
      entityId: id,
      kind: 'append',
      value: { ...report, id },
      priority: report.severity === 3 ? 0 : report.severity === 2 ? 1 : 2,
    }])
    return reply.code(200).send({ id })
  })
}
