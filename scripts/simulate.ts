import { createMokotowScenario } from "../packages/shared/src/verification/scenario.js";
import { verifyIncidents } from "../packages/shared/src/verification/index.js";

const now = Date.now();
const scenario = createMokotowScenario(now);
const { incidents } = verifyIncidents({ ...scenario, now });

console.log(JSON.stringify({
  ...scenario,
  histories: Object.fromEntries(scenario.histories),
  authorLocations: Object.fromEntries(scenario.authorLocations),
  generatedAt: now,
  incidents,
}, null, 2));
