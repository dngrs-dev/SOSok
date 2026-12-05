/**
 * `POST /api/sms/inbound`: webhook of SMS Gateway for Android (M4).
 *
 * A phone with no data but with cellular service sends "SOS1:…" by SMS to
 * the gateway phone, which forwards it here signed with HMAC-SHA256. The
 * message becomes an ordinary report op, so it goes through validation,
 * storage, verification and sync like any other report.
 *
 * Register in its own scope: it replaces the JSON parser to check the
 * signature over the raw body.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  COMPACT_PREFIX,
  type CompactReport,
  decodeCompact,
  type Op,
  parseHlc,
  type Report,
  reportOp,
} from '@sosok/shared';
import type { FastifyInstance } from 'fastify';

export interface SmsInboundOptions {
  /** Signing key from the gateway app (Settings → Webhooks → Signing Key). */
  secret: string;
  /** OSM resource ids in `poi.geojson` order (SOS1 resource index). */
  resources?: readonly string[];
  importOps(ops: Op[]): unknown;
  now?: () => number;
}

const MAX_CLOCK_SKEW_MS = 5 * 60_000;
const ULID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * ULID-shaped id derived from the message: the same SMS delivered twice (a
 * webhook retry) gets the same id, so the op is stored once.
 */
export function smsReportId(message: string, wall: number): string {
  const hash = createHash('sha256').update(message).digest('hex').slice(0, 20);
  let bits = (BigInt(wall) << 80n) | BigInt('0x' + hash);
  let id = '';
  for (let i = 0; i < 26; i++) {
    id = ULID_ALPHABET[Number(bits & 31n)] + id;
    bits >>= 5n;
  }
  return id;
}

/** Report op for a decoded SMS, with an id that survives webhook retries. */
export function smsReportOp(message: string, decoded: CompactReport): Op {
  const id = smsReportId(message, parseHlc(decoded.createdHlc).wall);
  const report: Report = { ...decoded, id };
  const op = reportOp({ deviceId: report.deviceId, nextHlc: () => report.createdHlc }, report);
  return { ...op, opId: id };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export async function registerSmsInbound(
  server: FastifyInstance,
  options: SmsInboundOptions,
): Promise<void> {
  if (!options.secret) throw new RangeError('SMS webhook signing key is required');
  const now = options.now ?? Date.now;
  server.removeContentTypeParser('application/json');
  server.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body);
  });

  server.post('/api/sms/inbound', { bodyLimit: 4096 }, async (request, reply) => {
    const raw = request.body;
    const timestamp = request.headers['x-timestamp'];
    const signature = request.headers['x-signature'];
    if (
      !Buffer.isBuffer(raw) ||
      typeof timestamp !== 'string' ||
      !/^\d{10}$/.test(timestamp) ||
      Math.abs(now() - Number(timestamp) * 1000) > MAX_CLOCK_SKEW_MS ||
      typeof signature !== 'string' ||
      !/^[0-9a-f]{64}$/i.test(signature)
    ) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const expected = createHmac('sha256', options.secret).update(raw).update(timestamp).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
      return reply.code(401).send({ error: 'unauthorized' });
    }

    let body: Record<string, unknown>;
    try {
      body = record(JSON.parse(raw.toString('utf8')));
    } catch {
      return reply.code(400).send({ error: 'invalid_webhook' });
    }
    if (body.event !== undefined && body.event !== 'sms:received') {
      return reply.code(200).send({ ignored: true });
    }
    const payload = body.event === 'sms:received' ? record(body.payload) : body;
    const sender = payload.sender ?? payload.phoneNumber ?? payload.from;
    const message = typeof payload.message === 'string' ? payload.message.trim() : undefined;
    if (typeof sender !== 'string' || !sender || message === undefined) {
      return reply.code(400).send({ error: 'invalid_webhook' });
    }
    // Ordinary texts to the gateway number are not reports.
    if (!message.startsWith(COMPACT_PREFIX)) return reply.code(200).send({ ignored: true });

    let decoded: CompactReport;
    try {
      decoded = decodeCompact(message, options.resources);
    } catch {
      return reply.code(400).send({ error: 'invalid_report' });
    }
    if (parseHlc(decoded.createdHlc).wall > now() + MAX_CLOCK_SKEW_MS) {
      return reply.code(400).send({ error: 'invalid_report_time' });
    }
    const op = smsReportOp(message, decoded);
    await options.importOps([op]);
    request.log.info({ reportId: op.entityId, category: decoded.category }, 'sms report received');
    return reply.code(200).send({ id: op.entityId });
  });
}
