# PLAN.md status

What is done, where it lives, and why something differs from [PLAN.md](../PLAN.md). Checked against the integrated `main` plus the `finish/plan-audit` branch.

**Status:** ✅ done · 🔀 done differently (reason given) · ⚠️ needs a real device or a person.

## Contracts (§5)

| Item                             | Status | Where / why                                                                                                                                                                                                                                     |
| -------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entities, Op, merge rules        | ✅     | [packages/shared/src/types.ts](../packages/shared/src/types.ts), [merge.ts](../packages/shared/src/merge.ts); commutativity and idempotency tests                                                                                               |
| Extra fields                     | 🔀     | `Op.sig` (signatures), `Incident.manualStatus` (staff decision kept apart from the score), `Incident.votes`, `Report.authorLat/authorLon`, sync `accepted/rejected` (so a phone knows what to drop from its outbox). All additive and optional. |
| Confirmations G-set              | 🔀     | One set per status (`confirmations.ok` …), so the count shown is for the current status; `volunteer:<id>` marks an on-site check.                                                                                                               |
| Task state, cancelled staff-only | ✅     | Lattice in `merge.ts`; staff-only enforced by [authz.ts](../packages/shared/src/authz.ts) on the server and for QR imports                                                                                                                      |
| Staff decision overrides scoring | ✅     | `manualStatus` wins in projection and in the worker; only staff devices or HQ may write it                                                                                                                                                      |
| Server API                       | ✅     | [apps/server/README.md](../apps/server/README.md#api); plus `/api/staff`, `/api/broadcasts/:seq/eter`, `/api/verification`, `/api/demo/replay`                                                                                                  |
| `/api/sms/inbound`               | 🔀     | Registered only with `SMS_SECRET` (HMAC-signed webhook), so nobody can inject fake SMS reports.                                                                                                                                                 |
| SOS1 format                      | 🔀     | 21 bytes without text instead of ~22: severity needs no flag bits. Text is capped at 95 bytes so one SMS is ≤ 160 characters.                                                                                                                   |

## F1 PWA shell and design system

| Item                                                                     | Status | Where / why                                                                                                                                                           |
| ------------------------------------------------------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo, Vite, React, TS, Tailwind, ESLint/Prettier, commitlint + husky | ✅     | root config, `.husky/commit-msg`                                                                                                                                      |
| Precache app, basemap, POIs, glyphs                                      | ✅     | [apps/web/vite.config.ts](../apps/web/vite.config.ts), [sw.ts](../apps/web/src/sw.ts) answers PMTiles range requests from the precache                                |
| Status indicator                                                         | 🔀     | A small icon in the app bar plus one plain sentence only when it matters ("No internet. Waiting to be sent: 2"), instead of technical "Online/Offline/Syncing" words. |
| Contrast, touch targets, icon + label, no small grey text                | ✅     | Tokens in [index.css](../apps/web/src/index.css) (every pair checked for AA); 48 px targets, 56 px for primary and SOS; axe: 0 violations                             |
| Dark default + light theme, PL default + EN, install prompt              | ✅     | `ui/settings.ts`, `i18n/`, `ui/InstallPrompt.tsx`                                                                                                                     |
| Phone-only, native look                                                  | ✅     | Phone-width column on large screens, native app bar, tab bar, bottom sheets, grouped lists (user requirement)                                                         |
| Pinch zoom                                                               | 🔀     | Not disabled: `user-scalable=no` breaks WCAG 1.4.4. Double-tap zoom is off (`touch-action: manipulation`); the map has its own zoom.                                  |

## F2 Offline map and resources

| Item                                       | Status | Where / why                                                                                                                                                                                          |
| ------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fetch-osm.ts` → `poi.geojson`             | ✅     | 1,124 points; bus-stop and picnic "shelters" are filtered out                                                                                                                                        |
| Oligocene wells                            | ✅     | 18 wells already in OSM, so none had to be added by hand                                                                                                                                             |
| Power points "added manually"              | 🔀     | Generators placed at the 18 district town halls from OSM (`source: staff`): real addresses instead of invented ones                                                                                  |
| `pmtiles extract`                          | 🔀     | Own TypeScript extractor ([scripts/fetch-tiles.ts](../scripts/fetch-tiles.ts)), no Go CLI needed; maxzoom 13 (13 MB) because a 27 MB file could not be pushed over a slow uplink; MapLibre overzooms |
| Layers per type, status colours, 4 filters | ✅     | [features/map/](../apps/web/src/features/map/)                                                                                                                                                       |
| 3 nearest working points                   | 🔀     | "Working" = not known to be empty or closed: OSM points start with no status, so a strict "ok only" list would be empty                                                                              |
| Resource card, status ageing               | ✅     | `ResourceCard.tsx`, `ageing.ts` (an on-site volunteer check keeps a status trustworthy twice as long)                                                                                                |
| Problems visible on the map                | ✅     | User requirement: [problems.ts](../apps/web/src/features/map/problems.ts), "Problems" chip, no author data                                                                                           |

## F3 Resident report

| Item                                                    | Status | Where / why                                                                                                                                                  |
| ------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2-tap report, SOS long press, GPS on demand, map adjust | ✅     | [features/report/](../apps/web/src/features/report/)                                                                                                         |
| Text, photo ≤ 10 KB                                     | ✅     | `photo.ts`                                                                                                                                                   |
| "My reports" statuses                                   | ✅     | One plain sentence per report ("Waiting for internet", "Reached HQ", "The problem is confirmed", "Help is on the way", "Closed"); the step list opens on tap |
| "Empty" on a point creates a report                     | ✅     | Demo step 2: "empty"/"closed" become `resource_status` reports; "works"/"queue" only confirm the status                                                      |
| No network → SMS / QR / wait                            | ✅     | `NoNetworkPanel.tsx`                                                                                                                                         |

## F4 Local data and sync

| Item                                                        | Status | Where / why                                                                                                                                       |
| ----------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dexie schema, HLC, applyOp, outbox, priorities, 32 KB, gzip | ✅     | [apps/web/src/data/](../apps/web/src/data/), [packages/shared/](../packages/shared/)                                                              |
| Connectivity detector                                       | 🔀     | The sync request itself is the probe; `/api/health` is pinged only after a failure, with backoff. SSE hints instead of fast polling save battery. |
| Delta sync by cursor, idempotent                            | ✅     | `store.opsSince`, `INSERT OR IGNORE`                                                                                                              |
| Photos separately, on a good connection only                | ✅     | Photo is its own priority-3 op; held in "Low data" and on 2G/save-data                                                                            |
| Device identity Ed25519                                     | ✅     | `crypto.ts`; unknown devices may still send unsigned ops (trust on first use)                                                                     |
| Server Fastify + SQLite                                     | ✅     | [apps/server/](../apps/server/)                                                                                                                   |
| Conflicts screen                                            | ✅     | Settings → "Changes from several phones"                                                                                                          |
| Live UI after sync                                          | ✅     | Fixed: "My reports" stayed "queued" until reload ([core.ts](../apps/web/src/data/core.ts) `liveDeviceId`)                                         |

## F5 Alternative channels

| Item                                    | Status | Where / why                                                                                                                             |
| --------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Animated QR, "Received N changes"       | ✅     | [channels/qr.ts](../apps/web/src/channels/qr.ts), `QrScreen.tsx`                                                                        |
| Two-way exchange                        | 🔀     | "Show my code" after receiving sends the outbox (courier mode), not a peer-vector diff: simpler and always complete                     |
| Every phone is a courier                | ✅     | User requirement: Settings → "Pass on someone else's data"; tested end to end ([relay.test.ts](../apps/web/src/channels/relay.test.ts)) |
| SMS link, gateway intake, report weight | ✅     | `SmsScreen.tsx`, `apps/server/src/sms/`                                                                                                 |
| Eter over sound (P2)                    | ✅ ⚠️  | ggwave + signed ETR1 packet; tested headless (packet → sound → chunks → verified); needs a real speaker test                            |

## F6 Verification

| Item                                      | Status | Where / why                                                                                                                                                                                  |
| ----------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clustering, scoring, thresholds, priority | ✅     | [packages/shared/src/verification/](../packages/shared/src/verification/)                                                                                                                    |
| Votes "outdated / false"                  | ✅     | Volunteers vote on a task or a problem on the map; votes feed scoring                                                                                                                        |
| Author distance                           | ✅     | Sent only when the pin was moved away from GPS                                                                                                                                               |
| Anti-spam                                 | 🔀     | Regular reports over the limit are dropped; SOS is never dropped, only marked as spam. The spam penalty applies to every incident of that device, which acts as the "sharp reputation drop". |
| Orphaned incidents                        | ✅     | Emptied and hidden after re-clustering                                                                                                                                                       |

## F7 HQ dashboard

| Item                                                         | Status | Where / why                                                             |
| ------------------------------------------------------------ | ------ | ----------------------------------------------------------------------- |
| Queue, map, heatmap, actions, breakdown, broadcast, counters | ✅     | [features/staff/](../apps/web/src/features/staff/)                      |
| Phone and PC                                                 | ✅     | User requirement: columns on PC, two columns on tablets, tabs on phones |
| Staff key                                                    | ✅     | The dashboard asks for it when decisions would stay local               |
| Offline fallback matches the server                          | ✅     | Demo signals are served with `/api/verification` and kept on the laptop |

## F8 Volunteer, F9 energy, F10 demo, F11 docs

| Item                                                      | Status | Where / why                                                                      |
| --------------------------------------------------------- | ------ | -------------------------------------------------------------------------------- |
| Tasks, take → done, on-site confirmation, hand over by QR | ✅     | [features/volunteer/](../apps/web/src/features/volunteer/)                       |
| Battery saver                                             | ✅     | GPS on demand, no animations, dark, pull every 5 min, uploads batched except SOS |
| Low data                                                  | ✅     | No new photos, held photos, other people's photos left out of downloads          |
| Error boundary                                            | ✅     | `ui/ErrorBoundary.tsx`; data stays in IndexedDB                                  |
| Scenario, simulator, replay button                        | ✅ 🔀  | Replay also at `/sztab?demo` so it works on a production build                   |
| Conflict demo set                                         | 🔀     | Created live on two phones (DEMO.md step 5): more convincing than seeded data    |
| README, ARCHITECTURE, tests                               | ✅     | [README.md](../README.md), [ARCHITECTURE.md](ARCHITECTURE.md), ~260 unit tests   |
| Presentation, backup video                                | ⚠️     | Not in the repo; the team records them from [DEMO.md](DEMO.md)                   |

## Definition of Done (§10)

| Item                                                                       | Status                                               |
| -------------------------------------------------------------------------- | ---------------------------------------------------- |
| P0 of all modules on the HTTPS deployment                                  | ⚠️ deploy and run once on the final URL              |
| Full loop report → incident → task → done → status on the resident's phone | ✅ in tests and headless browser runs                |
| Offline start in airplane mode on Android and iPhone                       | ⚠️ verified in headless Chrome; needs real phones    |
| QR and SMS live                                                            | ⚠️ QR needs two cameras, SMS needs the gateway phone |
| Conflict demo + green merge tests                                          | ✅                                                   |
| UI in Polish and English                                                   | ✅ (i18n tests check every key in both)              |

## Commit rules (§9)

No AI attribution anywhere in the history. Two older commits break §9.1 (`03ac9a6 "part4"` and a few subjects over 72 characters); fixing them would mean rewriting the shared `main`, so they are left as they are.
