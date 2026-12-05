import { type Incident, projectIncident } from '@sosok/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import type { ReplayResponse, VerificationResponse } from './routes.js';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

function incidents(server: FastifyInstance): Incident[] {
  return server.store
    .listRecords('incident')
    .map((r) => projectIncident(r))
    .filter((i): i is Incident => i !== undefined);
}

it('replays the Mokotów scenario into incidents, fakes stay unverified', async () => {
  app = await buildApp({ verificationWorker: { debounceMs: 10_000, intervalMs: 0 } });
  const res = await app.inject({ method: 'POST', url: '/api/demo/replay' });
  expect(res.statusCode).toBe(201);
  const body = res.json<ReplayResponse>();
  expect(body).toMatchObject({ reports: 200, added: 200, incidents: 36 });

  const stored = incidents(app);
  expect(stored).toHaveLength(36);
  const fakes = stored.filter((i) => i.reportIds.some((id) => body.fakeReportIds.includes(id)));
  expect(fakes).toHaveLength(6);
  expect(fakes.every((i) => i.status === 'unverified')).toBe(true);
  expect(stored.filter((i) => i.category.startsWith('sos_'))).toHaveLength(3);
});

it('keeps the scenario signals in later worker runs', async () => {
  app = await buildApp({ verificationWorker: { debounceMs: 10_000, intervalMs: 0 } });
  const replay = (
    await app.inject({ method: 'POST', url: '/api/demo/replay' })
  ).json<ReplayResponse>();
  const result = app.verificationWorker!.run();
  const fakes = result.incidents.filter((i) =>
    i.reportIds.some((id) => replay.fakeReportIds.includes(id)),
  );
  expect(fakes.every((i) => i.status === 'unverified')).toBe(true);
});

it('serves the score breakdown of every incident', async () => {
  app = await buildApp({ verificationWorker: { debounceMs: 10_000, intervalMs: 0 } });
  await app.inject({ method: 'POST', url: '/api/demo/replay' });
  const res = await app.inject({ method: 'GET', url: '/api/verification' });
  expect(res.statusCode).toBe(200);
  const body = res.json<VerificationResponse>();
  const ids = incidents(app).map((i) => i.id);
  expect(Object.keys(body.breakdowns).sort()).toEqual(ids.sort());
  const first = body.breakdowns[ids[0]!]!;
  expect(first.independentDevices).toBeGreaterThan(0);
  expect(first.timeMultiplier).toBeGreaterThan(0);
  // Demo signals travel with it, for the dashboard's offline fallback.
  expect(body.demoSignals.histories.length).toBeGreaterThan(0);
  expect(body.demoSignals.authorLocations.length).toBeGreaterThan(0);
});

it('requires the staff token for a replay when one is set', async () => {
  app = await buildApp({ staffToken: 'secret', verificationWorker: { intervalMs: 0 } });
  expect((await app.inject({ method: 'POST', url: '/api/demo/replay' })).statusCode).toBe(401);
  const ok = await app.inject({
    method: 'POST',
    url: '/api/demo/replay',
    headers: { 'x-staff-token': 'secret' },
  });
  expect(ok.statusCode).toBe(201);
});

it('reports when the worker is off', async () => {
  app = await buildApp({ verificationWorker: false });
  expect((await app.inject({ method: 'GET', url: '/api/verification' })).statusCode).toBe(503);
});
