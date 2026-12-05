/**
 * Verification worker (M3): clusters reports into incidents, scores them and
 * writes the result back through `app.verification` as HQ-signed ops.
 *
 * It runs shortly after new ops arrive from any channel (HTTP sync, SMS, QR)
 * and on a timer, because credibility decays with time even when nothing new
 * arrives. The worker's own incident ops do not trigger another run.
 */
import { verifyIncidents, type Op, type VerificationResult } from '@sosok/shared';
import type { FastifyInstance } from 'fastify';
import type { VerificationStore } from '../verification-store.js';

export interface WorkerOptions {
  /** Wait for a burst of ops to settle before recomputing. Default 300 ms. */
  debounceMs?: number;
  /** Recompute this often anyway (time decay). Default 5 min; 0 disables. */
  intervalMs?: number;
  now?: () => number;
}

export interface VerificationWorker {
  /** Recompute now (also used by tests and the demo replay). */
  run(): VerificationResult;
  /** Result of the last run (score breakdowns for the dashboard). */
  latest(): { result: VerificationResult; computedAt: number } | undefined;
  /** Run after the debounce delay; repeated calls collapse into one run. */
  schedule(): void;
  stop(): void;
}

export function recomputeIncidents(store: VerificationStore, now = Date.now()): VerificationResult {
  const result = verifyIncidents({ ...store.read(), now });
  store.replaceIncidents(result.incidents);
  return result;
}

/** Whether stored ops can change the verification result. */
export function affectsVerification(ops: readonly Op[], hqDeviceId: string): boolean {
  return ops.some((op) => !(op.deviceId === hqDeviceId && op.entity === 'incident'));
}

export function startVerificationWorker(
  app: FastifyInstance,
  options: WorkerOptions = {},
): VerificationWorker {
  const debounceMs = options.debounceMs ?? 300;
  const intervalMs = options.intervalMs ?? 5 * 60_000;
  const now = options.now ?? Date.now;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let last: { result: VerificationResult; computedAt: number } | undefined;

  const worker: VerificationWorker = {
    run() {
      if (pending) clearTimeout(pending);
      pending = undefined;
      const computedAt = now();
      const result = recomputeIncidents(app.verification, computedAt);
      last = { result, computedAt };
      app.log.debug({ incidents: result.incidents.length }, 'incidents recomputed');
      return result;
    },
    latest() {
      return last;
    },
    schedule() {
      if (stopped || pending) return;
      pending = setTimeout(() => {
        pending = undefined;
        if (stopped) return;
        try {
          worker.run();
        } catch (error) {
          app.log.error({ err: error }, 'verification failed');
        }
      }, debounceMs);
    },
    stop() {
      stopped = true;
      if (pending) clearTimeout(pending);
      if (timer) clearInterval(timer);
      unsubscribe();
    },
  };

  const unsubscribe = app.store.onOpsAdded((ops) => {
    if (affectsVerification(ops, app.hq.deviceId)) worker.schedule();
  });
  const timer = intervalMs > 0 ? setInterval(() => worker.schedule(), intervalMs) : undefined;
  timer?.unref?.();
  app.addHook('onClose', async () => worker.stop());
  return worker;
}
