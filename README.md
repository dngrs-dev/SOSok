# SOSok

Offline-first app for neighbourhood mutual aid and crisis response headquarters, built for BEST Hacking League (BHL), track "Cyfrowa Tarcza: Systemy Odporne na Kryzys".

Residents see the nearest working water points, generators, pharmacies and shelters on an offline map and report problems in 2 taps. The crisis staff gets a verified picture of the situation without duplicates or false alarms. Data gets through even without internet: phone-to-phone via QR, via SMS and (bonus) via sound.

UI languages: Polish (default) and English.

- Development plan, modules and task split: [PLAN.md](PLAN.md)
- Rules for AI agents: [AGENTS.md](AGENTS.md)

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
| [Turf.js](https://turfjs.org/) (`@turf/distance`, `@turf/bearing`)                                                                                                                       | `apps/web`                                   | nearest resources, direction                                                       |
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
pnpm tunnel                # in a second terminal: public https://….trycloudflare.com URL
```

On Windows PowerShell set the token with `$env:STAFF_TOKEN = '…'` before `pnpm serve`.

Open the printed URL on the phones, then try airplane mode. The quick-tunnel URL changes on every restart, and a PWA's offline data belongs to its URL, so for the demo use a stable URL (named Cloudflare tunnel or Fly.io): see [apps/server/README.md](apps/server/README.md#deploy-https).

## Crisis headquarters (M3)

M3 uses TypeScript, React, Vite, MapLibre GL JS, Turf distance, ULID, and Fastify. The tests use Vitest. The scenario script runs through the TSX loader.

With the workspace dependencies installed, run the tests and generate the Mokotów drill data from the repository root.

    pnpm exec vitest run packages/shared/src/verification apps/server/src/verification apps/web/src/features/staff apps/web/src/features/volunteer
    node --import tsx scripts/simulate.ts
    pnpm exec vite

The development preview is at /apps/web/src/features/staff/demo.html on the Vite server. It loads a synthetic drill with 200 reports, six unverified false reports and three SOS incidents. The preview also exercises assignment and volunteer task completion with in-memory data.

### Integration

- Mount StaffDashboard at /sztab with the local reports, resources, tasks, volunteer list and verification result. Pass the Warsaw offline MapLibre style to the map. The component defaults to Polish and takes the active application language.
- Convert staff review and assignment actions to shared operations with reviewIncident and createIncidentTask. The volunteer UI can import listVolunteerTasks, transitionVolunteerTask and confirmResourceOnSite and write the resulting operations through the same sync layer.
- Use publishStaffBroadcast for the dashboard's announcement callback. The HQ endpoint authorizes the sender, signs the announcement, and publishes it for the other channels.
- The Fastify adapter attachVerificationWorker recomputes incidents after each successful sync response. To include new incidents in the current response, call recomputeIncidents after persisting incoming operations and before reading outgoing deltas. Use one integration point. Provide the previous snapshot and explicit staff decisions when reading the verification store so late reports retain the correct task and review references.

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) (see [PLAN.md §9.1](PLAN.md#91-commits-conventional-commits-mandatory)). AI tools must not be added as co-authors.
