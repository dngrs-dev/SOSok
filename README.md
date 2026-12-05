# SOSok

Offline-first app for neighbourhood mutual aid and crisis response headquarters, built for BEST Hacking League (BHL), track "Cyfrowa Tarcza: Systemy Odporne na Kryzys".

Residents see the nearest working water points, generators, pharmacies and shelters on an offline map and report problems in 2 taps. The crisis staff gets a verified picture of the situation without duplicates or false alarms. Data gets through even without internet: phone-to-phone via QR, via SMS and (bonus) via sound.

UI languages: Polish (default) and English.

- Development plan, modules and task split: [PLAN.md](PLAN.md)
- Rules for AI agents: [AGENTS.md](AGENTS.md)

## Technologies

The planned stack is described in [PLAN.md §3](PLAN.md#3-tech-stack). This section lists every technology actually used, as required by the competition rules.

| Technology | Where | Purpose |
|---|---|---|
| [pnpm workspaces](https://pnpm.io/workspaces) | repo | monorepo (`apps/*`, `packages/*`) |
| [TypeScript](https://www.typescriptlang.org/) (strict) | everywhere | one language on client and server |
| [Zod](https://zod.dev/) | `packages/shared` | validation of ops, reports and API requests |
| [ulid](https://github.com/ulid/javascript) | `packages/shared` | time-sortable ids generated offline |
| [tweetnacl](https://tweetnacl.js.org/) | `packages/shared` | Ed25519 device keys, signed ops and staff broadcasts |
| Hybrid Logical Clock (own implementation) | `packages/shared` | causal ordering of ops across devices |
| CRDT-style merge rules (own implementation) | `packages/shared` | LWW, PN-counter, G-set, task state lattice, append-only |
| [Dexie](https://dexie.org/) + [dexie-react-hooks](https://dexie.org/docs/dexie-react-hooks/useLiveQuery()) | `apps/web/src/data` | IndexedDB: local source of truth, op-log, outbox, live queries for React |
| [fflate](https://github.com/101arrowz/fflate) | `apps/web/src/data` | gzip of sync packets |
| [fake-indexeddb](https://github.com/dumbmatter/fakeIndexedDB) | `apps/web` (tests) | IndexedDB in Node for data layer tests |
| [Vitest](https://vitest.dev/) | `packages/shared`, `apps/server`, `apps/web` | unit tests |
| [Fastify](https://fastify.dev/) | `apps/server` | sync API, static hosting |
| [@fastify/compress](https://github.com/fastify/fastify-compress), [@fastify/cors](https://github.com/fastify/fastify-cors), [@fastify/static](https://github.com/fastify/fastify-static) | `apps/server` | gzip/brotli, CORS, serving the PWA |
| [SQLite](https://sqlite.org/) via [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | `apps/server` | append-only op-log and materialised entities in one file |
| [tsx](https://tsx.is/) | `apps/server` | runs the TypeScript server without a build step |
| [Docker](https://www.docker.com/), [Fly.io](https://fly.io/), [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) | deployment | HTTPS hosting of server + PWA (see [apps/server/README.md](apps/server/README.md)) |

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) (see [PLAN.md §9.1](PLAN.md#91-commits-conventional-commits-mandatory)). AI tools must not be added as co-authors.
