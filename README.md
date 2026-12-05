# SOSok

Offline-first app for neighbourhood mutual aid and crisis response headquarters, built for BEST Hacking League (BHL), track "Cyfrowa Tarcza: Systemy Odporne na Kryzys".

Residents see the nearest working water points, generators, pharmacies and shelters on an offline map and report problems in 2 taps. The crisis staff gets a verified picture of the situation without duplicates or false alarms. Data gets through even without internet: phone-to-phone via QR, via SMS and (bonus) via sound.

UI languages: Polish (default) and English.

- Development plan, modules and task split: [PLAN.md](PLAN.md)
- Architecture (op-log, merge rules, SOS1 format, QR transport, scoring): [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Demo and recording script: [docs/DEMO.md](docs/DEMO.md)
- Rules for AI agents: [AGENTS.md](AGENTS.md)

## Screenshots

| Offline map, nearest water               | Report queued without network                                           | Hand over by animated QR                     | One SMS, 21 bytes                       |
| ---------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------- |
| ![Offline map](docs/screenshots/map.png) | ![No network: SMS, QR or wait](docs/screenshots/my-reports-offline.png) | ![Animated QR](docs/screenshots/qr-send.png) | ![SMS report](docs/screenshots/sms.png) |

![HQ dashboard: incident queue, map with clusters, credibility](docs/screenshots/sztab.png)

## Technologies

The planned stack is described in [PLAN.md §3](PLAN.md#3-tech-stack). This section lists every technology actually used, as required by the competition rules.

| Technology                                                                                                                                                                               | Where                                        | Purpose                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------- |
| [pnpm workspaces](https://pnpm.io/workspaces)                                                                                                                                            | repo                                         | monorepo (`apps/*`, `packages/*`)                                                  |
| [TypeScript](https://www.typescriptlang.org/) (strict)                                                                                                                                   | everywhere                                   | one language on client and server                                                  |
| [React 19](https://react.dev/), [Vite 8](https://vite.dev/), [React Router 8](https://reactrouter.com/)                                                                                  | `apps/web`                                   | web app and routing (`/`, `/wolontariusz`, `/sztab`)                               |
| [Tailwind CSS 4](https://tailwindcss.com/)                                                                                                                                               | `apps/web`                                   | design tokens as CSS variables, dark and light themes                              |
| [Zustand](https://zustand.docs.pmnd.rs/)                                                                                                                                                 | `apps/web`                                   | persisted UI settings                                                              |
| [i18next](https://www.i18next.com/) + [react-i18next](https://react.i18next.com/)                                                                                                        | `apps/web`                                   | Polish (default) and English                                                       |
| [Lucide](https://lucide.dev/) (`lucide-react`, `lucide`)                                                                                                                                 | `apps/web`                                   | UI and map icons                                                                   |
| [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) (injectManifest), [Workbox](https://developer.chrome.com/docs/workbox)                                                              | `apps/web`                                   | service worker, precache of app, basemap and POIs (airplane mode)                  |
| [MapLibre GL JS 6](https://maplibre.org/), [PMTiles](https://protomaps.com/docs/pmtiles), [@protomaps/basemaps](https://github.com/protomaps/basemaps) (self-hosted glyphs and sprites)  | `apps/web`                                   | offline vector map of Warsaw                                                       |
| [Turf.js](https://turfjs.org/) (`@turf/distance`, `@turf/bearing`)                                                                                                                       | `apps/web`, `packages/shared`                | nearest resources, direction; report clustering radius                             |
| [OpenStreetMap](https://www.openstreetmap.org/) via the [Overpass API](https://overpass-api.de/), Protomaps daily planet build                                                           | `scripts`                                    | POI and basemap data, committed to the repo                                        |
| [Zod](https://zod.dev/)                                                                                                                                                                  | `packages/shared`                            | validation of ops, reports and API requests                                        |
| [ulid](https://github.com/ulid/javascript)                                                                                                                                               | `packages/shared`, `apps/web`                | time-sortable ids generated offline                                                |
| [tweetnacl](https://tweetnacl.js.org/)                                                                                                                                                   | `packages/shared`                            | Ed25519 device keys, signed ops and staff broadcasts                               |
| Hybrid Logical Clock (own implementation)                                                                                                                                                | `packages/shared`                            | causal ordering of ops across devices                                              |
| CRDT-style merge rules (own implementation)                                                                                                                                              | `packages/shared`                            | LWW, PN-counter, G-set, task state lattice, append-only                            |
| [Dexie](https://dexie.org/) + [dexie-react-hooks](<https://dexie.org/docs/dexie-react-hooks/useLiveQuery()>)                                                                             | `apps/web/src/data`                          | IndexedDB: local source of truth, op-log, outbox, live queries for React           |
| [fflate](https://github.com/101arrowz/fflate)                                                                                                                                            | `apps/web/src/data`                          | gzip of sync packets                                                               |
| [fake-indexeddb](https://github.com/dumbmatter/fakeIndexedDB)                                                                                                                            | `apps/web` (tests)                           | IndexedDB in Node for data layer tests                                             |
| [Vitest](https://vitest.dev/)                                                                                                                                                            | `packages/shared`, `apps/server`, `apps/web` | unit tests                                                                         |
| [Fastify](https://fastify.dev/)                                                                                                                                                          | `apps/server`                                | sync API, static hosting                                                           |
| [@fastify/compress](https://github.com/fastify/fastify-compress), [@fastify/cors](https://github.com/fastify/fastify-cors), [@fastify/static](https://github.com/fastify/fastify-static) | `apps/server`                                | gzip/brotli, CORS, serving the PWA                                                 |
| [SQLite](https://sqlite.org/) via [better-sqlite3](https://github.com/WiseLibs/better-sqlite3)                                                                                           | `apps/server`                                | append-only op-log and materialised entities in one file                           |
| [tsx](https://tsx.is/)                                                                                                                                                                   | `apps/server`, `scripts`                     | runs TypeScript without a build step                                               |
| [ESLint](https://eslint.org/) (typescript-eslint, react-hooks), [Prettier](https://prettier.io/), [commitlint](https://commitlint.js.org/) + [husky](https://typicode.github.io/husky/)  | repo                                         | code quality, Conventional Commits hook                                            |
| [qrcode](https://github.com/soldair/node-qrcode), [qr-scanner](https://github.com/nimiq/qr-scanner)                                                                                      | `apps/web/src/channels`                      | animated QR rendering and camera scanning (phone-to-phone sync)                    |
| Compression Streams API, Web Crypto API                                                                                                                                                  | `apps/web/src/channels`                      | deflate and checksum of QR packets                                                 |
| SOS1 compact report format (own implementation)                                                                                                                                          | `packages/shared`                            | a report in one SMS (~22 bytes without text)                                       |
| Node.js crypto (HMAC-SHA256)                                                                                                                                                             | `apps/server`                                | signed SMS webhook, deterministic SMS report ids                                   |
| [SMS Gateway for Android](https://sms-gate.app/)                                                                                                                                         | deployment                                   | forwards incoming SMS to HQ                                                        |
| [Docker](https://www.docker.com/), [Fly.io](https://fly.io/), [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)                        | deployment                                   | HTTPS hosting of server + PWA (see [apps/server/README.md](apps/server/README.md)) |

## Development

Requirements: Node.js 22+ and pnpm 10.

```sh
pnpm install
pnpm dev          # web app on http://localhost:5173 (talks to the API below)
pnpm dev:server   # HQ server on http://localhost:8787
pnpm test         # unit tests
pnpm lint
pnpm build        # production build with the service worker
```

In dev, set `VITE_API_URL=http://localhost:8787` (e.g. in `apps/web/.env.local`) so the Vite app syncs with the dev server. In production the server serves the PWA itself, on the same origin.

Offline data is committed to the repo and can be regenerated:

```sh
pnpm fetch-osm    # Warsaw POIs from Overpass -> apps/web/public/data/poi.geojson
pnpm fetch-tiles  # Warsaw basemap from the Protomaps build -> apps/web/public/map/warsaw.pmtiles
pnpm make-icons   # PWA icons -> apps/web/public/icons/
```

## Run on phones (HTTPS)

The service worker (and so offline start, camera and GPS on phones) only works on `localhost` or over HTTPS.

```sh
STAFF_TOKEN=… pnpm serve   # build the PWA and start the HQ server on :8787 (serves both)
                           # add SMS_SECRET=… to accept SMS reports (see below)
pnpm tunnel                # in a second terminal: public https://….trycloudflare.com URL
```

On Windows PowerShell set the token with `$env:STAFF_TOKEN = '…'` before `pnpm serve`.

Open the printed URL on the phones, then try airplane mode. The quick-tunnel URL changes on every restart, and a PWA's offline data belongs to its URL, so for the demo use a stable URL (named Cloudflare tunnel or Fly.io): see [apps/server/README.md](apps/server/README.md#deploy-https).

## Crisis headquarters (`/sztab`)

Open `/sztab` on the HQ laptop. Every report that reaches the server, by internet, SMS or a QR relay, goes through the verification worker in [apps/server/src/verification/](apps/server/src/verification/):

1. Reports are clustered into incidents by category, distance and time.
2. Each incident gets a credibility score. The signals are independent devices, author reputation, distance of the author, photo, negative votes, spam and time decay.
3. The worker writes the incidents back as HQ-signed ops, so every HQ laptop and every phone sees the same incidents.

The rules are in [packages/shared/src/verification/](packages/shared/src/verification/) and are covered by unit tests. The dashboard shows the queue, a map with clusters, resources and a heatmap, and the score breakdown of each incident. From the dashboard, staff can:

- confirm an incident, mark it a false alarm or resolve it (a staff decision overrides the score);
- assign a task to any volunteer or to a known one (volunteers see their short ID on `/wolontariusz`);
- broadcast a signed announcement, which shows as a banner on phones.

Without the server, the laptop runs the same verification locally on the data it has.

Demo scenario "Blackout in Mokotów": 200 reports with duplicates, 6 fakes and 3 SOS calls.

```sh
pnpm simulate                                    # verify locally: 36 incidents, fakes stay unverified
pnpm simulate --url http://localhost:8787        # replay on a running server (add --token if STAFF_TOKEN is set)
```

The dashboard has the same "Replay scenario" button in dev builds and at `/sztab?demo`.

## Channels without internet

- **QR, phone to phone:** "Hand over by QR" plays the phone's queued changes as an animated QR code, and the other phone scans it. The receiver carries the changes on to HQ with its next sync.
- **SMS:** a queued report can go as one SMS, `SOS1:…` (21 bytes without text), to the HQ gateway number. Set the number at build time with `VITE_SMS_NUMBER=+48…`, or enter it on the SMS screen.

Connect the SMS gateway:

1. Install [SMS Gateway for Android](https://sms-gate.app/) on a spare phone with an active SIM, and grant it access to incoming SMS.
2. Copy the signing key from **Settings → Webhooks → Signing Key**, and start HQ with `SMS_SECRET=<that key>`. Keep the key out of the web bundle.
3. Register an `sms:received` webhook pointing to `https://<hq-domain>/api/sms/inbound` ([webhook docs](https://docs.sms-gate.app/features/webhooks/)).
4. Test: on a phone with Wi-Fi and mobile data off but cellular on, send a report by SMS. It shows up on `/sztab` once. A webhook retry gives the same report, and when the phone later syncs the same report online, HQ does not count it twice.

Formats and limits: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) (see [PLAN.md §9.1](PLAN.md#91-commits-conventional-commits-mandatory)). AI tools must not be added as co-authors.
