import { afterEach, expect, it, vi } from "vitest";
import type { Incident } from "../../../../../packages/shared/src/types.js";
import { publishStaffBroadcast, reviewIncident } from "./actions.js";

afterEach(() => vi.unstubAllGlobals());

it("records a manual review as an incident operation", () => {
  const incident: Incident = {
    id: "incident-a", category: "blocked_road", reportIds: ["report-a"], lat: 52.19, lon: 21,
    credibility: 0.8, status: "confirmed", priority: 3, firstSeen: 1, lastSeen: 2,
  };
  expect(reviewIncident(incident, "false_alarm", {
    deviceId: "staff",
    next: () => ({ opId: "review-a", hlc: "10:0:staff" }),
  })).toMatchObject({ opId: "review-a", entity: "incident", entityId: incident.id, field: "status", value: "false_alarm" });
});

it("sends an announcement draft to the signing endpoint and handles rejection", async () => {
  const fetch = vi.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false });
  vi.stubGlobal("fetch", fetch);
  await publishStaffBroadcast("alert", "Exercise announcement");
  expect(fetch).toHaveBeenCalledWith("/api/broadcast", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "alert", payload: { message: "Exercise announcement" } }),
  });
  await expect(publishStaffBroadcast("alert", "Exercise announcement")).rejects.toThrow();
});
