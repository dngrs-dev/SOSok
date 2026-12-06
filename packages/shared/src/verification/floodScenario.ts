import { ulid } from 'ulid';
import { formatHlc } from '../hlc.js';
import type { Channel, Report, ReportCategory } from '../types.js';
import type { GeoPoint } from './cluster.js';
import type { DeviceHistory } from './score.js';

/**
 * "Flood in Mokotów": the presentation data set. A night of the Vistula
 * flooding the riverside part of Mokotów, as 200 reports from real places
 * that the verification turns into 36 incidents: 30 real ones and 6 fake
 * "bridge closed" reports from far-away devices with a bad history.
 */
export interface FloodSite {
  /** Stable key, so the server can pick incidents to confirm or assign. */
  key: string;
  place: string;
  category: ReportCategory;
  lat: number;
  lon: number;
  /** Reports at this place. */
  count: number;
  /** Minutes before `now` of the first report. */
  startMinutes: number;
  /** Minutes between the first and the last report. */
  spanMinutes: number;
  texts?: readonly string[];
}

export const FLOOD_SITES: readonly FloodSite[] = [
  // SOS: one report each, sent with the long press (no text).
  {
    key: 'sos-gosciniec',
    place: 'Siekierki, ul. Gościniec',
    category: 'sos_trapped',
    lat: 52.1797,
    lon: 21.0838,
    count: 1,
    startMinutes: 9,
    spanMinutes: 0,
  },
  {
    key: 'sos-powsinska',
    place: 'Sadyba, ul. Powsińska',
    category: 'sos_medical',
    lat: 52.1872,
    lon: 21.0611,
    count: 1,
    startMinutes: 16,
    spanMinutes: 0,
  },
  // Flooding along the river.
  {
    key: 'flood-czerniakowska',
    place: 'ul. Czerniakowska / Gagarina',
    category: 'flood',
    lat: 52.2027,
    lon: 21.0472,
    count: 8,
    startMinutes: 58,
    spanMinutes: 22,
    texts: ['Woda na jezdni po kostki, studzienki wybijają', 'Zalany przejazd przy Gagarina'],
  },
  {
    key: 'flood-bartycka',
    place: 'ul. Bartycka',
    category: 'flood',
    lat: 52.1958,
    lon: 21.0573,
    count: 8,
    startMinutes: 47,
    spanMinutes: 20,
    texts: ['Woda w piwnicy, poziom rośnie', 'Ogródki działkowe pod wodą'],
  },
  {
    key: 'flood-siekierkowska',
    place: 'ul. Siekierkowska',
    category: 'flood',
    lat: 52.1886,
    lon: 21.0752,
    count: 8,
    startMinutes: 39,
    spanMinutes: 18,
    texts: ['Woda wchodzi na parter bloku'],
  },
  {
    key: 'flood-augustowka',
    place: 'ul. Augustówka',
    category: 'flood',
    lat: 52.1761,
    lon: 21.0945,
    count: 7,
    startMinutes: 33,
    spanMinutes: 16,
    texts: ['Ulica zamieniła się w rzekę'],
  },
  {
    key: 'flood-sielecka',
    place: 'ul. Sielecka',
    category: 'flood',
    lat: 52.1962,
    lon: 21.0369,
    count: 7,
    startMinutes: 51,
    spanMinutes: 20,
    texts: ['Garaż podziemny zalany'],
  },
  {
    key: 'flood-nehru',
    place: 'ul. Nehru',
    category: 'flood',
    lat: 52.2105,
    lon: 21.0551,
    count: 7,
    startMinutes: 44,
    spanMinutes: 15,
  },
  {
    key: 'flood-jeziorna',
    place: 'Stegny, ul. Jeziorna',
    category: 'flood',
    lat: 52.1708,
    lon: 21.0724,
    count: 7,
    startMinutes: 27,
    spanMinutes: 14,
    texts: ['Woda podchodzi pod klatki schodowe'],
  },
  {
    key: 'flood-wolicka',
    place: 'ul. Wolicka',
    category: 'flood',
    lat: 52.1824,
    lon: 21.0665,
    count: 7,
    startMinutes: 22,
    spanMinutes: 12,
  },
  {
    key: 'flood-cypryjska',
    place: 'ul. Cypryjska',
    category: 'flood',
    lat: 52.1832,
    lon: 21.0952,
    count: 7,
    startMinutes: 18,
    spanMinutes: 10,
  },
  // No power.
  {
    key: 'power-chelmska',
    place: 'ul. Chełmska',
    category: 'no_power',
    lat: 52.2011,
    lon: 21.0335,
    count: 8,
    startMinutes: 84,
    spanMinutes: 40,
    texts: ['Nie ma prądu w całym bloku od 1:40'],
  },
  {
    key: 'power-sobieskiego',
    place: 'ul. Sobieskiego',
    category: 'no_power',
    lat: 52.1941,
    lon: 21.0447,
    count: 8,
    startMinutes: 80,
    spanMinutes: 38,
  },
  {
    key: 'power-stegny',
    place: 'Stegny, ul. Śródziemnomorska',
    category: 'no_power',
    lat: 52.1751,
    lon: 21.0616,
    count: 8,
    startMinutes: 76,
    spanMinutes: 35,
    texts: ['Ciemno na całym osiedlu, windy stoją'],
  },
  {
    key: 'power-sadyba',
    place: 'Sadyba, ul. Okrężna',
    category: 'no_power',
    lat: 52.1817,
    lon: 21.0581,
    count: 7,
    startMinutes: 72,
    spanMinutes: 30,
  },
  {
    key: 'power-pulawska',
    place: 'ul. Puławska / Dolna',
    category: 'no_power',
    lat: 52.2049,
    lon: 21.0217,
    count: 7,
    startMinutes: 69,
    spanMinutes: 30,
  },
  {
    key: 'power-wierzbno',
    place: 'Wierzbno, ul. Odyńca',
    category: 'no_power',
    lat: 52.1924,
    lon: 21.0153,
    count: 7,
    startMinutes: 66,
    spanMinutes: 28,
  },
  {
    key: 'power-ksawerow',
    place: 'Ksawerów',
    category: 'no_power',
    lat: 52.1846,
    lon: 21.0204,
    count: 7,
    startMinutes: 63,
    spanMinutes: 26,
  },
  // No water.
  {
    key: 'water-sielce',
    place: 'Sielce, ul. Belwederska',
    category: 'no_water',
    lat: 52.2057,
    lon: 21.0303,
    count: 8,
    startMinutes: 55,
    spanMinutes: 30,
    texts: ['Z kranu leci brązowa woda, potem nic'],
  },
  {
    key: 'water-dolny',
    place: 'Dolny Mokotów, ul. Konduktorska',
    category: 'no_water',
    lat: 52.1993,
    lon: 21.0398,
    count: 7,
    startMinutes: 52,
    spanMinutes: 28,
  },
  {
    key: 'water-stegny',
    place: 'Stegny, ul. Bonifacego',
    category: 'no_water',
    lat: 52.1786,
    lon: 21.0689,
    count: 7,
    startMinutes: 49,
    spanMinutes: 26,
  },
  {
    key: 'water-sadyba',
    place: 'Sadyba, ul. Zawodzie',
    category: 'no_water',
    lat: 52.1855,
    lon: 21.0731,
    count: 7,
    startMinutes: 45,
    spanMinutes: 24,
  },
  {
    key: 'water-czerniakow',
    place: 'ul. Czerniakowska / Podchorążych',
    category: 'no_water',
    lat: 52.2091,
    lon: 21.0417,
    count: 7,
    startMinutes: 41,
    spanMinutes: 22,
  },
  // Real blocked roads (flooded underpasses).
  {
    key: 'road-lazienkowska',
    place: 'Wisłostrada pod Mostem Łazienkowskim',
    category: 'blocked_road',
    lat: 52.2148,
    lon: 21.0505,
    count: 8,
    startMinutes: 38,
    spanMinutes: 20,
    texts: ['Przejazd pod wiaduktem zalany, auto utknęło'],
  },
  {
    key: 'road-gagarina',
    place: 'ul. Gagarina przy Belwederskiej',
    category: 'blocked_road',
    lat: 52.2003,
    lon: 21.0402,
    count: 7,
    startMinutes: 35,
    spanMinutes: 18,
  },
  {
    key: 'road-idzikowskiego',
    place: 'ul. Idzikowskiego',
    category: 'blocked_road',
    lat: 52.1898,
    lon: 21.0496,
    count: 7,
    startMinutes: 31,
    spanMinutes: 16,
    texts: ['Drzewo na jezdni, nie da się przejechać'],
  },
  {
    key: 'road-witosa',
    place: 'ul. Witosa przy Sikorskiego',
    category: 'blocked_road',
    lat: 52.1765,
    lon: 21.0466,
    count: 7,
    startMinutes: 28,
    spanMinutes: 14,
  },
  // Building damage and personal needs.
  {
    key: 'building-bartycka',
    place: 'ul. Nadwiślańska',
    category: 'building_damage',
    lat: 52.1919,
    lon: 21.0625,
    count: 7,
    startMinutes: 25,
    spanMinutes: 15,
    texts: ['Pęknięta ściana w piwnicy, woda podmywa fundament'],
  },
  {
    key: 'need-water-jeziorna',
    place: 'Stegny, ul. Jeziorna',
    category: 'need_water',
    lat: 52.1712,
    lon: 21.0731,
    count: 1,
    startMinutes: 12,
    spanMinutes: 0,
    texts: ['Starsza sąsiadka, 4. piętro, brak wody pitnej'],
  },
  {
    key: 'need-meds-sadyba',
    place: 'Sadyba, ul. Morszyńska',
    category: 'need_meds',
    lat: 52.1846,
    lon: 21.0662,
    count: 1,
    startMinutes: 11,
    spanMinutes: 0,
    texts: ['Insulina została w zalanym mieszkaniu'],
  },
];

/** Fake "bridge closed" reports: far-away authors with a bad history. */
const FAKE_TEXTS = [
  'Most Siekierkowski zamknięty, zawracajcie!',
  'Trasa Siekierkowska nieprzejezdna, most się sypie',
  'Most Siekierkowski zamknięty!!!',
];

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

export interface FloodScenario {
  reports: Report[];
  /** Report ids per site key, oldest first. */
  siteReports: Map<string, string[]>;
  fakeReportIds: string[];
  histories: Map<string, DeviceHistory>;
  authorLocations: Map<string, GeoPoint>;
}

const MINUTE = 60_000;

/** Virtual phone id ending in a short code, like real ids ("Telefon K7Q2"). */
function phoneId(n: number): string {
  return (
    'phone-' + ((n * 104_729 + 46_656) % 1_679_616).toString(36).toUpperCase().padStart(4, '0')
  );
}

export function createFloodScenario(now: number, seed = 2026): FloodScenario {
  const random = seededRandom(seed);
  const reports: Report[] = [];
  const siteReports = new Map<string, string[]>();
  const histories = new Map<string, DeviceHistory>();
  const authorLocations = new Map<string, GeoPoint>();
  const fakeReportIds: string[] = [];

  FLOOD_SITES.forEach((site, siteIndex) => {
    const isSos = site.category === 'sos_medical' || site.category === 'sos_trapped';
    const ids: string[] = [];
    for (let index = 0; index < site.count; index += 1) {
      const step = site.count > 1 ? (site.spanMinutes * MINUTE * index) / (site.count - 1) : 0;
      const time = now - site.startMinutes * MINUTE + Math.round(step);
      // Four phones per place, each with at most two reports.
      const deviceId = phoneId(siteIndex * 4 + (index % 4));
      const channel: Channel = isSos
        ? 'net'
        : index % 4 === 3
          ? 'qr'
          : index % 5 === 4
            ? 'sms'
            : 'net';
      const report: Report = {
        id: ulid(time, random),
        deviceId,
        category: site.category,
        severity: isSos
          ? 3
          : site.category === 'flood' || site.category.startsWith('need_')
            ? 2
            : 1,
        lat: site.lat + (random() - 0.5) * 0.0006,
        lon: site.lon + (random() - 0.5) * 0.0009,
        createdHlc: formatHlc({ wall: time, counter: index, deviceId }),
        accuracyM: 8 + Math.round(random() * 22),
        channel,
      };
      const text = site.texts?.[index];
      if (text) report.text = text;
      reports.push(report);
      ids.push(report.id);
      histories.set(deviceId, { confirmed: 3, reviewed: 5 });
      authorLocations.set(report.id, { lat: report.lat + 0.0001, lon: report.lon - 0.0001 });
    }
    siteReports.set(site.key, ids);
  });

  for (let index = 0; index < 6; index += 1) {
    const time = now - 6 * MINUTE - index * 40_000;
    const deviceId = phoneId(500 + index);
    const id = ulid(time, random);
    // Along the Trasa Siekierkowska, each far enough apart to stay separate.
    const lat = 52.1812 + index * 0.0021;
    const lon = 21.1012 - index * 0.0042;
    reports.push({
      id,
      deviceId,
      category: 'blocked_road',
      severity: 2,
      lat,
      lon,
      createdHlc: formatHlc({ wall: time, counter: 0, deviceId }),
      text: FAKE_TEXTS[index % FAKE_TEXTS.length]!,
      channel: 'sms',
    });
    fakeReportIds.push(id);
    histories.set(deviceId, { confirmed: 0, reviewed: 5 });
    // The authors sent it from Wola and Bemowo, kilometres away.
    authorLocations.set(id, { lat: lat + 0.045, lon: lon - 0.12 });
  }

  return { reports, siteReports, fakeReportIds, histories, authorLocations };
}
