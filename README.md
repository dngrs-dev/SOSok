# SOSok

Offline-first app for neighbourhood mutual aid and crisis response headquarters, built for BEST Hacking League (BHL), track "Cyfrowa Tarcza: Systemy Odporne na Kryzys".

Residents see the nearest working water points, generators, pharmacies and shelters on an offline map and report problems in 2 taps. The crisis staff gets a verified picture of the situation without duplicates or false alarms. Data gets through even without internet: phone-to-phone via QR, via SMS and (bonus) via sound.

UI languages: Polish (default) and English. The app and HQ open in light mode by default.

## Problem

In a blackout or a flood, mobile internet goes down within hours and cloud apps stop working. Residents do not know where to find water, power or a shelter. The crisis staff drowns in duplicate, unverified messages, or hears nothing at all.

## Solution

SOSok works fully on the phone: an offline map of Warsaw with the nearest working points, a report in 2 taps, and a queue that sends itself when any connection appears. Data also travels with no network at all, by phone-to-phone QR, by one SMS, or as sound. HQ sees incidents instead of raw messages, each with a credibility score it can explain, and closes the loop: report → verification → response → confirmation.

- Development plan, modules and task split: [PLAN.md](PLAN.md)
- Architecture (op-log, merge rules, SOS1 format, QR transport, scoring): [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Demo and recording script: [docs/DEMO.md](docs/DEMO.md)
- Rules for AI agents: [AGENTS.md](AGENTS.md)

## Screenshots

| Offline map, nearest water               | Report queued without network                                           | Hand over by animated QR                     | One SMS, 21 bytes                       |
| ---------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------- |
| ![Offline map](docs/screenshots/map.png) | ![No network: SMS, QR or wait](docs/screenshots/my-reports-offline.png) | ![Animated QR](docs/screenshots/qr-send.png) | ![SMS report](docs/screenshots/sms.png) |

![HQ dashboard: queue grouped by what needs attention, map, and the next step with the score explained in words](docs/screenshots/sztab.png)

## Technologies

The planned stack is described in [PLAN.md §3](PLAN.md#3-tech-stack). This section lists every technology actually used, as required by the competition rules.

| Technology                                                                                                                                                                                                                                 | Where                                        | Purpose                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------- |
| [pnpm workspaces](https://pnpm.io/workspaces)                                                                                                                                                                                              | repo                                         | monorepo (`apps/*`, `packages/*`)                                                     |
| [TypeScript](https://www.typescriptlang.org/) (strict)                                                                                                                                                                                     | everywhere                                   | one language on client and server                                                     |
| [React 19](https://react.dev/), [Vite 8](https://vite.dev/) (`@vitejs/plugin-react`), [React Router 8](https://reactrouter.com/)                                                                                                           | `apps/web`                                   | web app and routing (`/`, `/wolontariusz`, `/sztab`)                                  |
| [Tailwind CSS 4](https://tailwindcss.com/) (`@tailwindcss/vite`)                                                                                                                                                                           | `apps/web`                                   | design tokens as CSS variables, dark and light themes                                 |
| [Zustand](https://zustand.docs.pmnd.rs/)                                                                                                                                                                                                   | `apps/web`                                   | persisted UI settings                                                                 |
| [i18next](https://www.i18next.com/) + [react-i18next](https://react.i18next.com/)                                                                                                                                                          | `apps/web`                                   | Polish (default) and English                                                          |
| [Lucide](https://lucide.dev/) (`lucide-react`, `lucide`)                                                                                                                                                                                   | `apps/web`                                   | UI and map icons                                                                      |
| [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) (injectManifest), [Workbox](https://developer.chrome.com/docs/workbox) (`workbox-precaching`, `workbox-routing`, `workbox-range-requests`, `workbox-core`, `workbox-window`)          | `apps/web`                                   | service worker, precache of app, basemap and POIs (airplane mode)                     |
| [MapLibre GL JS 6](https://maplibre.org/), [PMTiles](https://protomaps.com/docs/pmtiles), [@protomaps/basemaps](https://github.com/protomaps/basemaps) (self-hosted glyphs and sprites)                                                    | `apps/web`                                   | offline vector map of Warsaw                                                          |
| [Turf.js](https://turfjs.org/) (`@turf/distance`, `@turf/bearing`, `@turf/helpers`)                                                                                                                                                        | `apps/web`, `packages/shared`                | nearest resources, direction; report clustering radius                                |
| [OpenStreetMap](https://www.openstreetmap.org/) via the [Overpass API](https://overpass-api.de/), Protomaps daily planet build                                                                                                             | `scripts`                                    | POI and basemap data, committed to the repo                                           |
| [@mapbox/vector-tile](https://github.com/mapbox/vector-tile-js), [pbf](https://github.com/mapbox/pbf)                                                                                                                                      | `scripts`                                    | reading basemap tiles to build the offline address index (`places.json`)              |
| [Photon](https://photon.komoot.io/) (OpenStreetMap geocoder by komoot)                                                                                                                                                                     | `apps/server`                                | house numbers in address search when online (`GET /api/geocode`, asked by the server) |
| [Zod](https://zod.dev/)                                                                                                                                                                                                                    | `packages/shared`                            | validation of ops, reports and API requests                                           |
| [ulid](https://github.com/ulid/javascript)                                                                                                                                                                                                 | `packages/shared`, `apps/web`                | time-sortable ids generated offline                                                   |
| [tweetnacl](https://tweetnacl.js.org/)                                                                                                                                                                                                     | `packages/shared`                            | Ed25519 device keys, signed ops and staff broadcasts                                  |
| Hybrid Logical Clock (own implementation)                                                                                                                                                                                                  | `packages/shared`                            | causal ordering of ops across devices                                                 |
| CRDT-style merge rules (own implementation)                                                                                                                                                                                                | `packages/shared`                            | LWW, PN-counter, G-set, task state lattice, append-only                               |
| [Dexie](https://dexie.org/) + [dexie-react-hooks](<https://dexie.org/docs/dexie-react-hooks/useLiveQuery()>)                                                                                                                               | `apps/web/src/data`                          | IndexedDB: local source of truth, op-log, outbox, live queries for React              |
| [fflate](https://github.com/101arrowz/fflate)                                                                                                                                                                                              | `apps/web/src/data`                          | gzip of sync packets                                                                  |
| [fake-indexeddb](https://github.com/dumbmatter/fakeIndexedDB)                                                                                                                                                                              | `apps/web` (tests)                           | IndexedDB in Node for data layer tests                                                |
| [Vitest](https://vitest.dev/)                                                                                                                                                                                                              | `packages/shared`, `apps/server`, `apps/web` | unit tests                                                                            |
| [Fastify](https://fastify.dev/)                                                                                                                                                                                                            | `apps/server`                                | sync API, static hosting                                                              |
| [@fastify/compress](https://github.com/fastify/fastify-compress), [@fastify/cors](https://github.com/fastify/fastify-cors), [@fastify/static](https://github.com/fastify/fastify-static)                                                   | `apps/server`                                | gzip/brotli, CORS, serving the PWA                                                    |
| [SQLite](https://sqlite.org/) via [better-sqlite3](https://github.com/WiseLibs/better-sqlite3)                                                                                                                                             | `apps/server`                                | append-only op-log and materialised entities in one file                              |
| [tsx](https://tsx.is/)                                                                                                                                                                                                                     | `apps/server`, `scripts`                     | runs TypeScript without a build step                                                  |
| [ESLint](https://eslint.org/) (`@eslint/js`, typescript-eslint, react-hooks, `eslint-config-prettier`, `globals`), [Prettier](https://prettier.io/), [commitlint](https://commitlint.js.org/) + [husky](https://typicode.github.io/husky/) | repo                                         | code quality, Conventional Commits hook                                               |
| [qrcode](https://github.com/soldair/node-qrcode), [qr-scanner](https://github.com/nimiq/qr-scanner)                                                                                                                                        | `apps/web/src/channels`                      | animated QR rendering and camera scanning (phone-to-phone sync)                       |
| Compression Streams API, Web Crypto API                                                                                                                                                                                                    | `apps/web/src/channels`                      | deflate and checksum of QR packets                                                    |
| SOS1 compact report format (own implementation)                                                                                                                                                                                            | `packages/shared`                            | a report in one SMS (21 bytes without text)                                           |
| [ggwave](https://github.com/ggerganov/ggwave) (MIT, WASM)                                                                                                                                                                                  | `apps/web/src/channels`                      | "Eter": signed HQ announcements over sound, received through the microphone           |
| Web Audio API, MediaDevices (microphone)                                                                                                                                                                                                   | `apps/web/src/channels`                      | playing and hearing Eter packets                                                      |
| [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)                                                                                                                                    | deployment                                   | `pnpm tunnel`: a quick public HTTPS URL for the laptop server (install separately)    |
| Node.js crypto (HMAC-SHA256)                                                                                                                                                                                                               | `apps/server`                                | signed SMS webhook, deterministic SMS report ids                                      |
| [SMS Gateway for Android](https://sms-gate.app/)                                                                                                                                                                                           | deployment                                   | forwards incoming SMS to HQ                                                           |
| [Docker](https://www.docker.com/), [Render](https://render.com/), [Fly.io](https://fly.io/), [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)                                           | deployment                                   | HTTPS hosting of server + PWA (see [apps/server/README.md](apps/server/README.md))    |

## Development

Requirements: Node.js 22+ and pnpm 10.28 (the version in `packageManager`; older pnpm tries to compile better-sqlite3). The root uses TypeScript 6.0 because typescript-eslint does not support TypeScript 7 yet; the packages typecheck with TypeScript 7.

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
pnpm build-places # Warsaw streets and places for offline address search -> apps/web/public/data/places.json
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

Open the printed URL on the phones, then try airplane mode. The quick-tunnel URL changes on every restart, and a PWA's offline data belongs to its URL, so for the demo use a stable URL (Render, Fly.io or a named Cloudflare tunnel): see [apps/server/README.md](apps/server/README.md#deploy-https).

## Crisis headquarters (`/sztab`)

Open `/sztab` on the HQ laptop. Every report that reaches the server, by internet, SMS or a QR relay, goes through the verification worker in [apps/server/src/verification/](apps/server/src/verification/):

1. Reports are clustered into incidents by category, distance and time.
2. Each incident gets a credibility score. The signals are independent devices, author reputation, distance of the author, photo, negative votes, spam and time decay.
3. The worker writes the incidents back as HQ-signed ops, so every HQ laptop and every phone sees the same incidents.

The rules are in [packages/shared/src/verification/](packages/shared/src/verification/) and are covered by unit tests. The dashboard shows the queue, a map with clusters, resources and a heatmap, and the score breakdown of each incident. From the dashboard, staff can:

- confirm an incident, mark it a false alarm or resolve it (a staff decision overrides the score);
- assign a task to any volunteer or to an available device by its short ID (shown on `/wolontariusz`);
- broadcast a signed announcement, which shows as a banner on phones.

Enable volunteer mode under **Ustawienia** to appear in the assignment roster after syncing with HQ. Returning to resident mode withdraws availability on the next sync. Both modes can report incidents, request water or medication, or send an SOS.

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

## Who may decide what (staff key)

Anyone can report, confirm a point, vote and take or finish a task. Decisions that only HQ may take are accepted only from HQ itself or from a device registered as staff: confirming or rejecting an incident, creating and cancelling tasks (PLAN.md §5.2). A laptop registers by syncing with the staff key (`STAFF_TOKEN`): open `/sztab` and enter the key when the dashboard asks for it. Without `STAFF_TOKEN` (local development) everyone counts as staff.

## Every phone is a courier

If a volunteer has no signal and a resident does, the resident opens **Settings → Pass on someone else's data**, scans the volunteer's QR code, and the volunteer's reports reach HQ through the resident's phone, with their signatures intact.

## Problems on the map

Reported problems are on the map for everyone, with plain labels: "Not confirmed", "Probable", "Confirmed by HQ", "Resolved". The map never shows who reported a problem. "I see it too" adds your own report; volunteers on site can mark a problem "No longer true" or "False alarm", which lowers its credibility at HQ.

## Eter: announcements over sound

HQ publishes an announcement and plays it as sound ("Publish and play as sound"), through the laptop speakers, a siren or a radio. Phones listen by themselves: with **Settings → Listen for HQ announcements** on (offered at the end of the intro), the microphone stays open while the app is on screen, with no button to press. A signed announcement takes over the whole screen, flashes and vibrates in a long pattern, so someone who cannot hear the siren still notices it; after "Got it" it stays in the banner.

- The sound is decoded chunk by chunk on the phone. Nothing is recorded or sent.
- The packet is signed with the HQ key, so phones show only real HQ announcements and reject forged ones. A phone must have synced once to know the HQ key.
- A microphone icon in the top bar shows that listening is on; listening pauses while the app is in the background.

## Address search

The resident map, the report form and the HQ map have an address field. Every named street, neighbourhood and known place in Warsaw ships with the app (`places.json`, 180 KB gzipped), so a street is found offline. With a house number and a network, the server adds the exact house through Photon (OpenStreetMap); the phone never talks to the geocoder directly. On the resident map the nearest points are then counted from the address; in a report the address replaces tapping the map.

## Limitations and roadmap

- Test on real devices before the demo: airplane mode on Android and iPhone, camera QR between two phones, the SMS gateway, and Eter through a speaker.
- As a web app, Eter listens only while the app is open on screen; listening with the screen locked needs the native wrapper from the roadmap. Offline address search finds streets, not house numbers.
- Devices that never synced can send unsigned ops (trust on first use); once the server knows a device's key, its ops must be signed.
- The full list of what is done, what differs from PLAN.md and why: [docs/PLAN-STATUS.md](docs/PLAN-STATUS.md). The roadmap (Meshtastic/LoRa, a native Android wrapper, PSP shelter data) is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#limitations-and-roadmap).

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) (see [PLAN.md §9.1](PLAN.md#91-commits-conventional-commits-mandatory)). AI tools must not be added as co-authors.
