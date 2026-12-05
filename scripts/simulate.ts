/**
 * "Blackout in Mokotów" simulator (PLAN.md F10): 200 reports from virtual
 * devices with realistic GPS and time spread, including duplicates, 6 fakes
 * and 3 SOS calls.
 *
 *   pnpm simulate                          # verify locally, print a summary
 *   pnpm simulate --json                   # dump the scenario and incidents
 *   pnpm simulate --url http://localhost:8787 [--token STAFF_TOKEN]
 *                                          # replay on a running server; phones
 *                                          # and /sztab receive it like real data
 */
import { parseArgs } from 'node:util';
import {
  createMokotowScenario,
  type Incident,
  verifyIncidents,
} from '../packages/shared/src/index.js';

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    token: { type: 'string', default: process.env.STAFF_TOKEN ?? '' },
    json: { type: 'boolean', default: false },
  },
});

function summary(incidents: readonly Incident[], fakeReportIds: readonly string[]): string {
  const byStatus = new Map<string, number>();
  for (const i of incidents) byStatus.set(i.status, (byStatus.get(i.status) ?? 0) + 1);
  const fakes = incidents.filter((i) => i.reportIds.some((id) => fakeReportIds.includes(id)));
  const sos = incidents.filter((i) => i.category.startsWith('sos_'));
  return [
    `incidents: ${incidents.length}`,
    `by status: ${[...byStatus].map(([s, n]) => `${s} ${n}`).join(', ')}`,
    `fakes: ${fakes.length} incidents, ${fakes.filter((i) => i.status === 'unverified').length} unverified`,
    `SOS: ${sos.length}`,
  ].join('\n');
}

async function replay(baseUrl: string, token: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (token) headers['x-staff-token'] = token;
  const res = await fetch(new URL('/api/demo/replay', baseUrl), { method: 'POST', headers });
  if (res.status === 401) throw new Error('Staff token required: pass --token or set STAFF_TOKEN');
  if (!res.ok) throw new Error(`Replay failed: HTTP ${res.status}`);
  const body = (await res.json()) as { reports: number; added: number; incidents: number };
  console.log(
    `Replayed ${body.reports} reports (${body.added} new) on ${baseUrl}: ${body.incidents} incidents.`,
  );
}

const now = Date.now();
if (values.url) {
  await replay(values.url, values.token ?? '');
} else {
  const scenario = createMokotowScenario(now);
  const result = verifyIncidents({ ...scenario, now });
  if (values.json) {
    console.log(
      JSON.stringify(
        {
          ...scenario,
          histories: Object.fromEntries(scenario.histories),
          authorLocations: Object.fromEntries(scenario.authorLocations),
          generatedAt: now,
          incidents: result.incidents,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`reports: ${scenario.reports.length}`);
    console.log(summary(result.incidents, scenario.fakeReportIds));
  }
}
