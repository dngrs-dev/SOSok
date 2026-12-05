import Fastify from "fastify";
import { expect, it, vi } from "vitest";
import type { Incident, Report } from "../../../../packages/shared/src/types.js";
import { createMokotowScenario } from "../../../../packages/shared/src/verification/scenario.js";
import { attachVerificationWorker } from "./worker.js";

it("recomputes after successful sync, preserves review decisions and ignores failed sync", async () => {
  const app = Fastify();
  const scenario = createMokotowScenario(Date.now());
  let reports: Report[] = [];
  let previousIncidents: Incident[] = [];
  const reviews = new Map<string, "false_alarm">();
  const replaceIncidents = vi.fn((incidents: readonly Incident[]) => { previousIncidents = [...incidents]; });

  attachVerificationWorker(app, {
    read: () => ({ reports, previousIncidents, reviews }),
    replaceIncidents,
  });
  app.post<{ Body: Report[] }>("/api/sync", (request, reply) => {
    if (!Array.isArray(request.body)) return reply.code(400).send({ error: "Invalid payload" });
    reports = [...reports, ...request.body];
    return { cursor: reports.length, ops: [], more: false };
  });

  try {
    expect((await app.inject({ method: "POST", url: "/api/sync", payload: scenario.reports })).statusCode).toBe(200);
    await vi.waitFor(() => expect(previousIncidents).toHaveLength(36));
    const selected = previousIncidents[0].id;
    reviews.set(selected, "false_alarm");
    expect((await app.inject({ method: "POST", url: "/api/sync", payload: scenario.reports })).statusCode).toBe(200);
    await vi.waitFor(() => expect(previousIncidents.find((item) => item.id === selected)?.status).toBe("false_alarm"));
    expect(previousIncidents).toHaveLength(36);
    expect((await app.inject({ method: "POST", url: "/api/sync", payload: {} })).statusCode).toBe(400);
    expect(replaceIncidents).toHaveBeenCalledTimes(2);
  } finally {
    await app.close();
  }
});
