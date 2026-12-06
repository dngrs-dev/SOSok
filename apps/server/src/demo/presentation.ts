/**
 * Presentation data set ("Flood in Mokotów") and the reset that brings the
 * server back to it before every rehearsal or recording.
 *
 * Reports come from `createFloodScenario` as ordinary report ops of virtual
 * phones, as if 200 people had synced. On top, HQ has already worked for a
 * while: water points and shelters are checked, some incidents are confirmed,
 * volunteers carry out tasks and one announcement is out.
 */
import {
  createFloodScenario,
  formatHlc,
  incidentDecisionOp,
  occupancyOp,
  type Op,
  type OpContext,
  putOp,
  reportOp,
  resourceStatusOps,
  type ResourceStatus,
  taskStateOps,
} from '@sosok/shared';
import type { FastifyInstance } from 'fastify';
import { ulid } from 'ulid';

const MINUTE = 60_000;

/** Volunteers on duty, with names and positions in `DEMO_VOLUNTEER_PROFILES`. */
export const DEMO_VOLUNTEERS = [
  'volunteer-anna',
  'volunteer-olek',
  'volunteer-kuba',
  'volunteer-emil',
] as const;

/** Names and approximate positions (~100 m) HQ shows for the demo volunteers. */
const DEMO_VOLUNTEER_PROFILES: Record<
  (typeof DEMO_VOLUNTEERS)[number],
  { name: string; lat: number; lon: number }
> = {
  'volunteer-anna': { name: 'Anna', lat: 52.188, lon: 21.012 },
  'volunteer-olek': { name: 'Olek', lat: 52.195, lon: 21.024 },
  'volunteer-kuba': { name: 'Kuba', lat: 52.178, lon: 21.005 },
  'volunteer-emil': { name: 'Emil', lat: 52.201, lon: 21.041 },
};

/** Real points from `poi.geojson` with the state HQ knows about. */
const RESOURCE_STATES: readonly {
  id: string;
  status: ResourceStatus;
  minutesAgo: number;
  occupancy?: number;
}[] = [
  { id: 'osm:node/10992159716', status: 'ok', minutesAgo: 9 }, // MPWiK, Siekierki
  { id: 'osm:node/12265951099', status: 'ok', minutesAgo: 12 }, // Ujęcie "Stępińska"
  { id: 'osm:node/10809018173', status: 'ok', minutesAgo: 25 }, // "Służew nad Dolinką"
  { id: 'osm:node/12348033097', status: 'ok', minutesAgo: 18 }, // Dzielnica Mokotów
  { id: 'osm:node/5033158087', status: 'ok', minutesAgo: 30 },
  { id: 'osm:node/7916729994', status: 'queue', minutesAgo: 8 },
  { id: 'osm:node/1504107524', status: 'empty', minutesAgo: 20 }, // flooded, Siekierki
  { id: 'osm:node/783666885', status: 'empty', minutesAgo: 15 }, // Stegny
  { id: 'osm:node/14405842340', status: 'ok', minutesAgo: 10, occupancy: 64 },
  { id: 'osm:node/14318238622', status: 'ok', minutesAgo: 6, occupancy: 120 },
  { id: 'osm:node/13831991190', status: 'ok', minutesAgo: 14, occupancy: 38 },
  { id: 'osm:way/113796039', status: 'ok', minutesAgo: 22 }, // generator at the town hall
];

/** Incidents HQ has already confirmed, by flood site key. */
const CONFIRMED = [
  'flood-czerniakowska',
  'flood-bartycka',
  'road-lazienkowska',
  'power-chelmska',
  'water-sielce',
  'sos-powsinska',
  'need-water-jeziorna',
  'need-meds-sadyba',
] as const;

/** Tasks already sent out, with how far each one got. */
const TASKS: readonly {
  site: string;
  title: string;
  volunteer?: (typeof DEMO_VOLUNTEERS)[number];
  state: 'open' | 'taken' | 'done';
}[] = [
  {
    site: 'sos-powsinska',
    title: 'Pomoc medyczna: Sadyba, ul. Powsińska',
    volunteer: 'volunteer-kuba',
    state: 'taken',
  },
  {
    site: 'need-water-jeziorna',
    title: 'Zanieść 6 l wody: Stegny, ul. Jeziorna',
    volunteer: 'volunteer-anna',
    state: 'taken',
  },
  {
    site: 'need-meds-sadyba',
    title: 'Dostarczyć insulinę: ul. Morszyńska',
    volunteer: 'volunteer-olek',
    state: 'done',
  },
  {
    site: 'flood-czerniakowska',
    title: 'Worki z piaskiem: Czerniakowska / Gagarina',
    state: 'open',
  },
];

const ANNOUNCEMENT =
  'Punkt pomocy: Urząd Dzielnicy Mokotów, ul. Rakowiecka 25/27. Prąd z agregatu, ładowanie telefonów, woda.';

export interface PresentationResult {
  epoch: string;
  reports: number;
  incidents: number;
  volunteers: number;
}

/** Context of a virtual phone whose ops carry the given wall time. */
function phone(deviceId: string, wall: number): OpContext {
  let counter = 0;
  return { deviceId, nextHlc: () => formatHlc({ wall, counter: counter++, deviceId }) };
}

/** Wipe the server and load the presentation data set. */
export function resetToPresentation(app: FastifyInstance, now = Date.now()): PresentationResult {
  const epoch = ulid(now);
  app.store.resetData(epoch);

  const scenario = createFloodScenario(now);
  app.verification.setDemoSignals(scenario);
  app.importOps(
    scenario.reports.map((report) =>
      reportOp({ deviceId: report.deviceId, nextHlc: () => report.createdHlc }, report),
    ),
  );
  const first = app.verificationWorker?.run();
  const incidentOf = (site: string): string | undefined => {
    const reportId = scenario.siteReports.get(site)?.[0];
    return first?.incidents.find((i) => reportId && i.reportIds.includes(reportId))?.id;
  };

  const hq = app.hq.opContext();
  const staffOps: Op[] = [];
  const known = new Set((app.verification.read().resources ?? []).map((r) => r.id));
  for (const state of RESOURCE_STATES) {
    if (!known.has(state.id)) continue;
    const checkedAt = now - state.minutesAgo * MINUTE;
    staffOps.push(...resourceStatusOps(hq, state.id, state.status, checkedAt));
    if (state.occupancy) staffOps.push(occupancyOp(hq, state.id, state.occupancy));
  }
  for (const site of CONFIRMED) {
    const id = incidentOf(site);
    if (id) staffOps.push(incidentDecisionOp(hq, id, 'confirmed'));
  }

  const volunteerOps: Op[] = [];
  TASKS.forEach((task, index) => {
    const incidentId = incidentOf(task.site);
    if (!incidentId) return;
    const id = ulid(now - (20 - index) * MINUTE);
    staffOps.push(
      putOp(hq, 'task', id, { title: task.title, priority: 3, incidentId, state: 'open' }, 1),
    );
    if (!task.volunteer || task.state === 'open') return;
    const taken = phone(task.volunteer, now - (12 - index) * MINUTE);
    volunteerOps.push(...taskStateOps(taken, id, 'taken', task.volunteer));
    if (task.state === 'done') {
      volunteerOps.push(...taskStateOps(phone(task.volunteer, now - 3 * MINUTE), id, 'done'));
    }
  });
  app.hq.commit(staffOps);
  app.importOps(volunteerOps);

  // The task that is done closes its incident.
  const done = TASKS.find((task) => task.state === 'done');
  const closed = done && incidentOf(done.site);
  if (closed) app.hq.commit([incidentDecisionOp(app.hq.opContext(), closed, 'resolved')]);

  for (const deviceId of DEMO_VOLUNTEERS) {
    app.store.setVolunteerPresence(deviceId, {
      hlc: formatHlc({ wall: now, counter: 0, deviceId }),
      available: true,
      ...DEMO_VOLUNTEER_PROFILES[deviceId],
      sig: '',
    });
  }
  app.hq.broadcast('info', { message: ANNOUNCEMENT });

  const result = app.verificationWorker?.run();
  return {
    epoch,
    reports: scenario.reports.length,
    incidents: (result ?? first)?.incidents.length ?? 0,
    volunteers: DEMO_VOLUNTEERS.length,
  };
}
