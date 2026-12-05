# SOSok

Offline-first app for neighbourhood mutual aid and crisis response headquarters, built for BEST Hacking League (BHL), track "Cyfrowa Tarcza: Systemy Odporne na Kryzys".

Residents see the nearest working water points, generators, pharmacies and shelters on an offline map and report problems in 2 taps. The crisis staff gets a verified picture of the situation without duplicates or false alarms. Data gets through even without internet: phone-to-phone via QR, via SMS and (bonus) via sound.

UI languages: Polish (default) and English.

- Development plan, modules and task split: [PLAN.md](PLAN.md)
- Rules for AI agents: [AGENTS.md](AGENTS.md)

## Technologies

The planned stack is described in [PLAN.md §3](PLAN.md#3-tech-stack). This section lists every technology actually used, as required by the competition rules.

| Area | Technology |
|---|---|
| Monorepo and language | pnpm workspaces, TypeScript (strict) |
| Web app | React 19, Vite 8, React Router 8 |
| Styling | Tailwind CSS 4 (design tokens as CSS variables, dark and light themes) |
| UI state | Zustand (persisted settings) |
| i18n | i18next + react-i18next (Polish default, English) |
| Icons | Lucide (`lucide-react` for UI, `lucide` for map icons) |
| PWA / offline | vite-plugin-pwa (injectManifest), Workbox (`workbox-precaching`, `workbox-routing`, `workbox-range-requests`, `workbox-window`) |
| Map | MapLibre GL JS 6, PMTiles (`pmtiles`), Protomaps basemap styles (`@protomaps/basemaps`), Protomaps glyphs and sprites (self-hosted) |
| Geo logic | Turf.js (`@turf/distance`, `@turf/bearing`) |
| IDs | `ulid` |
| Map and POI data | OpenStreetMap via the Overpass API, Protomaps daily planet build |
| Tests | Vitest |
| Code quality | ESLint (typescript-eslint, react-hooks), Prettier, commitlint + husky |
| Scripts | tsx (`scripts/*.ts`) |

## Development

Requirements: Node.js 20+ and pnpm 9.

```sh
pnpm install
pnpm dev          # web app on http://localhost:5173
pnpm test         # unit tests
pnpm lint
pnpm build        # production build with the service worker
```

Offline data is committed to the repo and can be regenerated:

```sh
pnpm fetch-osm    # Warsaw POIs from Overpass -> apps/web/public/data/poi.geojson
pnpm fetch-tiles  # Warsaw basemap from the Protomaps build -> apps/web/public/map/warsaw.pmtiles
pnpm make-icons   # PWA icons -> apps/web/public/icons/
```

The service worker (and so offline start, camera and GPS on phones) only works on `localhost` or over HTTPS. To try airplane mode, run `pnpm build && pnpm --filter @sosok/web preview`, open the app once, then go offline and reload.

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) (see [PLAN.md §9.1](PLAN.md#91-commits-conventional-commits-mandatory)). AI tools must not be added as co-authors.
