import type { FastifyInstance } from "fastify";
import type { Incident } from "../../../../packages/shared/src/types.js";
import {
  verifyIncidents,
  type VerificationInput,
  type VerificationResult,
} from "../../../../packages/shared/src/verification/index.js";

export interface VerificationStore {
  read(): Omit<VerificationInput, "now">;
  replaceIncidents(incidents: readonly Incident[]): void;
}

export function recomputeIncidents(store: VerificationStore, now = Date.now()): VerificationResult {
  const result = verifyIncidents({ ...store.read(), now });
  store.replaceIncidents(result.incidents);
  return result;
}

export function attachVerificationWorker(app: FastifyInstance, store: VerificationStore): void {
  app.addHook("onResponse", async (request, reply) => {
    if (request.method === "POST" && request.routeOptions.url === "/api/sync" && reply.statusCode < 300) {
      recomputeIncidents(store);
    }
  });
}
