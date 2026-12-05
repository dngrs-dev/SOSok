import {
  createMokotowScenario,
  type Incident,
  projectIncident,
  formatHlc,
  incidentDecisionOp,
  reportOp,
  signOp,
  generateDeviceKeys,
  deviceIdFromPublicKey,
} from '@sosok/shared';
import { afterEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { affectsVerification } from './worker.js';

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

function scenarioOps(now: number) {
  const { reports } = createMokotowScenario(now);
  return reports.map((r) => reportOp({ deviceId: r.deviceId, nextHlc: () => r.createdHlc }, r));
}

it('recomputes incidents after reports arrive, once per burst', async () => {
  app = await buildApp({ verificationWorker: { debounceMs: 20, intervalMs: 0 } });
  const run = vi.spyOn(app.verificationWorker!, 'run');
  const ops = scenarioOps(Date.now());
  // Two sync batches in a row collapse into one run.
  expect(app.importOps(ops.slice(0, 100)).rejected).toBe(0);
  expect(app.importOps(ops.slice(100)).rejected).toBe(0);
  await vi.waitFor(() => expect(incidents(app!)).toHaveLength(36));
  expect(run).toHaveBeenCalledTimes(1);
  // The worker's own incident ops do not trigger it again.
  await new Promise((r) => setTimeout(r, 60));
  expect(run).toHaveBeenCalledTimes(1);
});

it('keeps a staff decision when it recomputes', async () => {
  app = await buildApp({ verificationWorker: { debounceMs: 10, intervalMs: 0 } });
  app.importOps(scenarioOps(Date.now()));
  await vi.waitFor(() => expect(incidents(app!)).toHaveLength(36));
  const target = incidents(app).find((i) => i.status !== 'false_alarm')!;

  const keys = generateDeviceKeys();
  const staff = deviceIdFromPublicKey(keys.publicKey);
  const later = Date.now() + 1000;
  let counter = 0;
  const ctx = {
    deviceId: staff,
    nextHlc: () => formatHlc({ wall: later, counter: counter++, deviceId: staff }),
  };
  const decision = signOp(incidentDecisionOp(ctx, target.id, 'false_alarm'), keys);
  expect(app.importOps([decision]).rejectedOps).toEqual([]);
  app.verificationWorker!.run();
  const after = incidents(app).find((i) => i.id === target.id)!;
  expect(after.status).toBe('false_alarm');
  expect(after.priority).toBe(0);
  expect(incidents(app)).toHaveLength(36);
});

it('can be turned off', async () => {
  app = await buildApp({ verificationWorker: false });
  expect(app.verificationWorker).toBeUndefined();
});

it('ignores only the incident ops HQ wrote itself', () => {
  const op = (deviceId: string, entity: 'incident' | 'report') =>
    ({ deviceId, entity }) as Parameters<typeof affectsVerification>[0][number];
  expect(affectsVerification([op('hq', 'incident')], 'hq')).toBe(false);
  expect(affectsVerification([op('hq', 'report')], 'hq')).toBe(true);
  expect(affectsVerification([op('staff', 'incident')], 'hq')).toBe(true);
});
