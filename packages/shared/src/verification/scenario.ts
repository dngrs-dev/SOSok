import { ulid } from 'ulid';
import { formatHlc } from '../hlc.js';
import type { Report, ReportCategory, Resource } from '../types.js';
import type { GeoPoint } from './cluster.js';
import type { DeviceHistory } from './score.js';

const CATEGORIES: ReportCategory[] = [
  'no_water',
  'no_power',
  'flood',
  'blocked_road',
  'fire',
  'building_damage',
  'resource_status',
  'other',
];

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

export function createMokotowScenario(
  now: number,
  seed = 2026,
): {
  reports: Report[];
  resources: Resource[];
  fakeReportIds: string[];
  histories: Map<string, DeviceHistory>;
  authorLocations: Map<string, GeoPoint>;
} {
  const random = seededRandom(seed);
  const reports: Report[] = [];
  const resources: Resource[] = [
    {
      id: 'demo:water-east',
      type: 'water',
      name: 'Sielce',
      lat: 52.193,
      lon: 21.035,
      status: 'ok',
      statusConfirmedAt: now,
      confirmations: [],
      source: 'staff',
    },
    {
      id: 'demo:water-west',
      type: 'water',
      name: 'Wierzbno',
      lat: 52.192,
      lon: 21.003,
      status: 'empty',
      statusConfirmedAt: now,
      confirmations: [],
      source: 'staff',
    },
    {
      id: 'demo:shelter',
      type: 'shelter',
      name: 'Mokotów A',
      lat: 52.19,
      lon: 21.02,
      status: 'ok',
      statusConfirmedAt: now,
      confirmations: [],
      occupancy: 38,
      capacity: 100,
      source: 'staff',
    },
    {
      id: 'demo:hospital',
      type: 'hospital',
      name: 'Mokotów B',
      lat: 52.202,
      lon: 21.016,
      status: 'ok',
      statusConfirmedAt: now,
      confirmations: [],
      source: 'staff',
    },
  ];
  const histories = new Map<string, DeviceHistory>();
  const authorLocations = new Map<string, GeoPoint>();
  const fakeReportIds: string[] = [];

  for (let site = 0; site < 30; site += 1) {
    const isSos = site < 3;
    const category = isSos
      ? site === 1
        ? 'sos_trapped'
        : 'sos_medical'
      : CATEGORIES[site % CATEGORIES.length]!;
    const count = isSos ? 1 : site < 5 ? 8 : 7;
    const center = { lat: 52.184 + Math.floor(site / 6) * 0.006, lon: 20.999 + (site % 6) * 0.009 };

    for (let reportIndex = 0; reportIndex < count; reportIndex += 1) {
      const time = now - 20_000 - Math.floor(random() * 8 * 60_000);
      const deviceId = 'mokotow-device-' + (site * 4 + (reportIndex % 4));
      const report: Report = {
        id: ulid(time, random),
        deviceId,
        category,
        severity: isSos ? 3 : site % 3 === 0 ? 2 : 1,
        lat: center.lat + (random() - 0.5) * 0.00055,
        lon: center.lon + (random() - 0.5) * 0.0008,
        createdHlc: formatHlc({ wall: time, counter: reportIndex, deviceId }),
        accuracyM: 12 + Math.round(random() * 20),
        channel: reportIndex % 3 === 0 ? 'qr' : 'net',
      };
      if (category === 'resource_status') report.resourceStatus = 'empty';
      reports.push(report);
      histories.set(deviceId, { confirmed: 3, reviewed: 5 });
      authorLocations.set(report.id, { lat: report.lat + 0.0001, lon: report.lon - 0.0002 });
    }
  }

  for (let index = 0; index < 6; index += 1) {
    const time = now - 5 * 60_000 - index * 1000;
    const deviceId = 'demo-source-' + index;
    const id = ulid(time, random);
    const lat = 52.22 + index * 0.003;
    const lon = 21.016 + (index % 2) * 0.009;
    reports.push({
      id,
      deviceId,
      category: 'blocked_road',
      severity: 2,
      lat,
      lon,
      createdHlc: formatHlc({ wall: time, counter: 0, deviceId }),
      channel: 'sms',
    });
    fakeReportIds.push(id);
    histories.set(deviceId, { confirmed: 0, reviewed: 5 });
    authorLocations.set(id, { lat: lat - 0.04, lon: lon + 0.03 });
  }

  return { reports, resources, fakeReportIds, histories, authorLocations };
}
