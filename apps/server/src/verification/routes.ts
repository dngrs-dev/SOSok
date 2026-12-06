/**
 * HTTP side of verification (M3):
 *
 * - `GET /api/verification`: score breakdowns of the last worker run, so the
 *   dashboard can explain every credibility value ("3 devices +60%…").
 * - `POST /api/demo/replay` (staff): replays the "Blackout in Mokotów"
 *   scenario as ordinary report ops, as if 200 phones had synced.
 * - `POST /api/demo/reset` (staff): wipes the data and loads the presentation
 *   data set ("Flood in Mokotów"); phones clear their copy on the next sync.
 */
import {
  createMokotowScenario,
  type OpContext,
  reportOp,
  type ScoreBreakdown,
} from '@sosok/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { resetToPresentation } from '../demo/presentation.js';
import type { StoredDemoSignals } from '../verification-store.js';

export interface VerificationResponse {
  computedAt: number;
  limitedReportCount: number;
  breakdowns: Record<string, ScoreBreakdown>;
  /**
   * Signals of the replayed demo scenario (author history and position of the
   * virtual devices). Dashboards keep them for their offline fallback, so local
   * scores match the server.
   */
  demoSignals: StoredDemoSignals;
}

export interface ReplayResponse {
  reports: number;
  added: number;
  incidents: number;
  fakeReportIds: string[];
}

/** Each report is signed by nobody and dated by its own `createdHlc`. */
function replayContext(deviceId: string, hlc: string): OpContext {
  return { deviceId, nextHlc: () => hlc };
}

export function registerVerificationRoutes(
  app: FastifyInstance,
  isStaff: (request: FastifyRequest) => boolean,
): void {
  app.get('/api/verification', async (_request, reply) => {
    const worker = app.verificationWorker;
    if (!worker) return reply.code(503).send({ error: 'verification worker is off' });
    const latest = worker.latest() ?? { result: worker.run(), computedAt: Date.now() };
    const response: VerificationResponse = {
      computedAt: latest.computedAt,
      limitedReportCount: latest.result.limitedReportCount,
      breakdowns: Object.fromEntries(latest.result.breakdowns),
      demoSignals: app.verification.demoSignals(),
    };
    return response;
  });

  app.post('/api/demo/replay', async (request, reply) => {
    if (!isStaff(request)) return reply.code(401).send({ error: 'staff token required' });
    const scenario = createMokotowScenario(Date.now());
    app.verification.setDemoSignals(scenario);
    const ops = scenario.reports.map((report) =>
      reportOp(replayContext(report.deviceId, report.createdHlc), report),
    );
    const imported = app.importOps(ops);
    const incidents = app.verificationWorker?.run().incidents.length ?? 0;
    request.log.info({ added: imported.added, incidents }, 'scenario replayed');
    const response: ReplayResponse = {
      reports: scenario.reports.length,
      added: imported.added,
      incidents,
      fakeReportIds: scenario.fakeReportIds,
    };
    return reply.code(201).send(response);
  });

  app.post('/api/demo/reset', async (request, reply) => {
    if (!isStaff(request)) return reply.code(401).send({ error: 'staff token required' });
    const result = resetToPresentation(app);
    request.log.info(result, 'presentation data restored');
    return reply.code(201).send(result);
  });
}
