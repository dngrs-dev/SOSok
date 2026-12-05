import { createHmac } from 'node:crypto';
import { encodeCompact, formatHlc, projectReport } from '@sosok/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, expect, it } from 'vitest';
import { buildApp } from '../app.js';

const secret = 'fixture-gateway-key-without-any-live-access';
let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

function sos(deviceId = 'fixture-phone', wall = Date.now() - 60_000) {
  return encodeCompact({
    category: 'sos_medical',
    severity: 3,
    deviceId,
    lat: 52.22,
    lon: 21.01,
    createdHlc: formatHlc({ wall, counter: 0, deviceId }),
    text: 'Duszność, 3 piętro',
  });
}

function signed(body: unknown, key = secret) {
  const payload = JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', key).update(payload).update(timestamp).digest('hex');
  return {
    method: 'POST' as const,
    url: '/api/sms/inbound',
    headers: {
      'content-type': 'application/json',
      'x-timestamp': timestamp,
      'x-signature': signature,
    },
    payload,
  };
}

function storedReports(server: FastifyInstance) {
  return server.store.listRecords('report').map(projectReport);
}

it('turns a signed SMS into one report op, also on webhook retries', async () => {
  app = await buildApp({ smsSecret: secret, verificationWorker: false });
  const request = signed({
    event: 'sms:received',
    payload: { phoneNumber: '+48123456789', message: sos() },
  });
  const first = await app.inject(request);
  const retry = await app.inject(request);
  expect(first.statusCode).toBe(200);
  expect(retry.json()).toEqual(first.json());
  const { id } = first.json<{ id: string }>();
  expect(id).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
  expect(app.store.countOps()).toBe(1);
  expect(storedReports(app)).toEqual([
    expect.objectContaining({
      id,
      category: 'sos_medical',
      channel: 'sms',
      text: 'Duszność, 3 piętro',
    }),
  ]);
});

it('rejects unsigned or tampered webhooks', async () => {
  app = await buildApp({ smsSecret: secret, verificationWorker: false });
  const body = { event: 'sms:received', payload: { phoneNumber: '+48123456789', message: sos() } };
  const tampered = signed(body);
  expect((await app.inject({ ...tampered, payload: tampered.payload + ' ' })).statusCode).toBe(401);
  expect((await app.inject(signed(body, 'wrong-key'))).statusCode).toBe(401);
  const { headers, ...rest } = signed(body);
  expect(
    (await app.inject({ ...rest, headers: { 'content-type': headers['content-type'] } }))
      .statusCode,
  ).toBe(401);
  expect(app.store.countOps()).toBe(0);
});

it('ignores ordinary texts and other gateway events, refuses broken reports', async () => {
  app = await buildApp({ smsSecret: secret, verificationWorker: false });
  const text = await app.inject(
    signed({ event: 'sms:received', payload: { phoneNumber: '+48', message: 'Hi, call me' } }),
  );
  expect(text.json()).toEqual({ ignored: true });
  const other = await app.inject(signed({ event: 'sms:sent', payload: {} }));
  expect(other.json()).toEqual({ ignored: true });
  const broken = await app.inject(
    signed({ event: 'sms:received', payload: { phoneNumber: '+48', message: 'SOS1:AAAA' } }),
  );
  expect(broken.statusCode).toBe(400);
  const future = await app.inject(
    signed({
      event: 'sms:received',
      payload: { phoneNumber: '+48', message: sos('fixture-phone', Date.now() + 3_600_000) },
    }),
  );
  expect(future.json()).toEqual({ error: 'invalid_report_time' });
  expect(app.store.countOps()).toBe(0);
});

it('keeps JSON parsing for every other route', async () => {
  app = await buildApp({ smsSecret: secret, verificationWorker: false });
  const res = await app.inject({
    method: 'POST',
    url: '/api/broadcast',
    payload: { kind: 'info', payload: { message: 'Woda wróciła' } },
  });
  expect(res.statusCode).toBe(201);
});

it('is not registered without a signing key', async () => {
  app = await buildApp({ verificationWorker: false });
  const res = await app.inject(signed({ event: 'sms:received', payload: {} }));
  expect(res.statusCode).toBe(404);
});

it('feeds SMS reports to the verification worker', async () => {
  app = await buildApp({
    smsSecret: secret,
    verificationWorker: { debounceMs: 10_000, intervalMs: 0 },
  });
  await app.inject(
    signed({ event: 'sms:received', payload: { phoneNumber: '+48', message: sos() } }),
  );
  const { incidents } = app.verificationWorker!.run();
  expect(incidents).toEqual([expect.objectContaining({ category: 'sos_medical' })]);
});
