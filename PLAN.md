# SOSok — Development Plan

> **SOSok** is an offline-first app for neighbourhood mutual aid and crisis response headquarters.
> Residents see the nearest working water points, generators, pharmacies and shelters on an offline map, report a problem in 2 taps, and the crisis staff gets a verified picture of the situation without duplicates or false alarms. Data gets through even without internet: phone-to-phone via QR, via SMS and (bonus) via sound.

This document is the single source of truth for the 4 team members / agents. Each module owns its own folders, its own tasks and clear contracts with the others. Priorities: **P0** — no demo without it, **P1** — what wins the hackathon, **P2** — if there is capacity left.

**UI languages:** Polish (default) and English. All user-facing strings go through i18n keys.

---

## 1. Concept in one paragraph

Blackout or flood: mobile internet disappears within ~2 hours (Spain, 28 Apr 2025), voice calls within ~4. Cloud apps are dead. SOSok runs fully locally on the phone, syncs whenever any channel appears, and merges conflicts using rules that understand what the data means. The crisis staff does not see 300 chaotic messages but 40 incidents with a credibility score, assigns volunteers and closes the loop "report → verification → response → confirmation".

**Three "wow" mechanics that must be in the demo:**
1. **Airplane mode on stage** — everything still works: map, finding water, reporting, send queue.
2. **Phone-to-phone QR sync** with no network at all (a volunteer acts as a "human courier" carrying data to HQ).
3. **A report in a single SMS** — binary format of ~30–40 bytes ("Twój raport waży 38 bajtów").

**Bonus (P2):** "Eter" — staff broadcasts signed announcements as sound (loudspeaker / radio), phones receive them through the microphone.

---

## 2. How the plan covers the judging criteria

| Criterion (weight) | What in SOSok addresses it | Module |
|---|---|---|
| Creativity and innovation (30%) | Network-free QR sync; report in one SMS; credibility score and duplicate merging; resource status "ageing"; bonus: signed data over sound | M2, M3, M4 |
| Relevance to the theme, offline (20%) | PWA with offline map; local DB as source of truth; outbox; priority queue; minimal traffic (deltas, compression, packet size limit); battery saving mode | M1, M2 |
| Practical use (20%) | Full loop: resident report → cluster/credibility → staff assigns volunteer → volunteer completes → status updates for everyone; real OSM data for Warsaw | M1, M3 |
| Design and ease of interaction (20%) | High contrast, large touch targets, 2 taps to report, SOS by long press, icon + label, PL/EN, dark theme | M1 (design system), M3 (dashboard) |
| Completeness and deployment value (10%) | Deterministic conflict merging with tests; live conflict demo; stable prototype; documented technologies; deployment story (server on a laptop/RPi at HQ) | M2, M4 |

---

## 3. Tech stack

One language (TypeScript) on client and server, so merge logic, HLC, codec and scoring are **one shared codebase**, tested once.

| Layer | Technology | Why |
|---|---|---|
| Monorepo | pnpm workspaces | `apps/web`, `apps/server`, `packages/shared` |
| Language | TypeScript (strict) | shared types between modules |
| Frontend | React + Vite | fast start, PWA plugin |
| PWA / offline | `vite-plugin-pwa` (Workbox) | precache app, map, POIs |
| Styling | Tailwind CSS | quick high-contrast design system |
| UI state | Zustand | simple global state |
| Routing | React Router | `/` resident, `/wolontariusz` volunteer, `/sztab` staff |
| i18n | `i18next` + `react-i18next` (or a plain dictionary) | PL default, EN |
| Local DB | Dexie (IndexedDB) | on-device source of truth, outbox, op-log |
| Map | MapLibre GL JS + `pmtiles` + `@protomaps/basemaps` | vector map as a single `warsaw.pmtiles` file, offline |
| Geo logic | Turf.js (`distance`, `clustersDbscan`, `nearestPoint`) | nearest resource, clustering |
| IDs | `ulid` | time-sortable IDs without a server |
| Crypto | `tweetnacl` | device key (Ed25519): signing reports and staff broadcasts |
| Compression | `fflate` | gzip/deflate for QR and sync packets |
| QR | `qrcode` (generate) + `qr-scanner` (scan), or `@lo-fi/qr-data-sync` | animated QR to transfer a packet |
| Sound (P2) | `ggwave` (MIT, WASM) | "Eter": data over sound, 8–16 B/s, Reed-Solomon |
| Server | Node.js + Fastify | sync API, serves static files |
| Server DB | SQLite via `better-sqlite3` | single file, runs on a laptop/RPi |
| Validation | `zod` | shared request schemas in `packages/shared` |
| SMS gateway (P1) | Android phone running [SMS Gateway for Android](https://github.com/capcom6/android-sms-gateway) (incoming SMS webhook) | real SMS report intake |
| POI data | Overpass API (OSM) → script → `poi.geojson` committed to repo | real Warsaw points, no network needed at runtime |
| Tests | Vitest (shared, server), Playwright (P2, e2e) | merge, HLC, codec, scoring |
| Code quality | ESLint + Prettier | consistent style across 4 agents |
| Demo deployment | Server + static on HTTPS (Fly.io / Render) **or** laptop + Cloudflare Tunnel | Service Worker, camera and geolocation on phones work **only over HTTPS** |

> Important: on phones, `http://192.168.x.x` gives you no Service Worker, no camera and no GPS. The demo needs an HTTPS domain.

---

## 4. Architecture

```
┌──────────────────────── Phone (PWA) ───────────────────────────┐
│  UI (React)  ──►  Store (Zustand)  ──►  Dexie (IndexedDB)       │
│    │                                   ├─ entities (resources,  │
│    │                                   │   reports, incidents,  │
│    │                                   │   tasks)               │
│    │                                   ├─ oplog (all operations)│
│    │                                   └─ outbox (not yet sent) │
│  MapLibre + warsaw.pmtiles + poi.geojson (precached)            │
│  Sync engine ──► channels: HTTP │ QR │ SMS │ Sound (P2)         │
└─────────────────────────────┬──────────────────────────────────┘
                              │ op-log deltas, compressed, prioritised
┌─────────────────────────────▼──────── HQ server ───────────────┐
│ Fastify API: /api/sync, /api/sms/inbound, /api/broadcast        │
│ SQLite: ops (append-only), entities (materialised), devices     │
│ Verification worker: clustering + credibility scoring           │
│ Serves /sztab (dashboard) and the PWA static files              │
└─────────────────────────────────────────────────────────────────┘
```

Principles:
- **Local-first:** the UI only reads/writes the local DB. The network is a background detail.
- **Op-log:** every change is an operation with an HLC timestamp. Entities are the result of applying operations (deterministic, identical on client and server).
- **Idempotency:** every operation has an `opId` (ULID). Replays do not change state, so all channels (HTTP, QR, SMS, sound) can deliver duplicates safely.

---

## 5. Shared contracts (`packages/shared`) — built first

All modules depend on these types. **Owner: M2**, but the first version is agreed by everyone and committed first. After that, contract changes go through M2 only.

### 5.1 Entities

```ts
type ResourceType = 'water' | 'power' | 'meds' | 'shelter' | 'hospital' | 'food' | 'charging';
type ResourceStatus = 'ok' | 'queue' | 'empty' | 'closed' | 'unknown';

interface Resource {
  id: string;                 // osm:node/123 or ulid
  type: ResourceType;
  name: string;
  lat: number; lon: number;
  status: ResourceStatus;
  statusConfirmedAt: number;  // ms; used for status confidence "ageing"
  confirmations: string[];    // deviceIds, G-set
  occupancy?: number;         // PN-counter (people in a shelter)
  capacity?: number;
  source: 'osm' | 'user' | 'staff';
}

type ReportCategory =
  | 'sos_medical' | 'sos_trapped' | 'fire' | 'flood' | 'blocked_road'
  | 'no_water' | 'no_power' | 'building_damage' | 'resource_status' | 'other';

interface Report {             // immutable (append-only) → no conflicts
  id: string;                  // ulid
  deviceId: string;
  category: ReportCategory;
  severity: 1 | 2 | 3;         // 3 = threat to life
  lat: number; lon: number; accuracyM?: number;
  createdHlc: string;
  text?: string;               // ≤ 140 chars
  resourceId?: string;
  resourceStatus?: ResourceStatus;
  photoThumb?: string;         // ≤ 10 KB, HTTP channel only
  channel: 'net' | 'qr' | 'sms' | 'sound';
  sig?: string;                // device signature (Ed25519)
}

type IncidentStatus = 'unverified' | 'probable' | 'confirmed' | 'false_alarm' | 'resolved';

interface Incident {
  id: string;
  category: ReportCategory;
  reportIds: string[];
  lat: number; lon: number;    // centroid
  credibility: number;         // 0..1
  status: IncidentStatus;
  priority: number;            // sort order for HQ
  firstSeen: number; lastSeen: number;
}

type TaskState = 'open' | 'taken' | 'done' | 'cancelled';
interface Task {
  id: string;
  incidentId?: string; resourceId?: string;
  title: string;
  assigneeDeviceId?: string;
  state: TaskState;            // monotonic lattice
  priority: number;
}

interface Broadcast {          // staff announcement (alert, "water is back")
  id: string; seq: number;
  kind: 'alert' | 'resource_update' | 'info';
  payload: unknown;
  sig: string;                 // signed with the HQ key
}
```

### 5.2 Operations and merging

```ts
type MergeKind = 'lww' | 'counter' | 'gset' | 'state' | 'append';

interface Op {
  opId: string;               // ulid, unique
  hlc: string;                // Hybrid Logical Clock "wallMs:counter:deviceId"
  deviceId: string;
  entity: 'resource' | 'report' | 'task' | 'incident';
  entityId: string;
  field?: string;
  kind: MergeKind;
  value: unknown;
  priority: 0 | 1 | 2 | 3;    // 0 = SOS, 3 = photos/minor
}
```

Merge rules (identical on client and server, covered by tests):

| Data | Rule | Why |
|---|---|---|
| Plain fields (`status`, `name`, `notes`) | **Per-field LWW** by HLC, tie → higher `deviceId` | two edits to different fields are both kept |
| Shelter `occupancy`, number of canisters | **PN-counter**: sum of per-device deltas | two offline volunteers each add +5 → result is +10, not +5 |
| `confirmations` | **G-set** (union) | confirmations never disappear |
| `Task.state` | **Lattice** `open < taken < done`, `cancelled` is terminal (staff only) | a completed task cannot be "revived" by a stale write |
| `Report` | **Append-only** | reports are never edited, only followed by new ones |
| Manual staff decision (`false_alarm`, `confirmed`) | Overrides automatic scoring | a human has the final word |

### 5.3 Server API

```
POST /api/sync
  req:  { deviceId, cursor: number, ops: Op[] }          // ops ≤ 32 KB, sorted by priority
  res:  { cursor: number, ops: Op[], more: boolean }     // deltas since cursor, paginated
POST /api/sms/inbound      // webhook from SMS Gateway: { from, message } → decodeCompact → Op
GET  /api/broadcasts?since=seq
POST /api/broadcast        // staff: create a signed announcement
GET  /api/health           // for the connectivity detector
```

### 5.4 Compact format (SMS / QR / sound)

`encodeCompact(report) → string` and `decodeCompact(string) → Report`:

```
[ver:1B][cat:1B][sev+flags:1B][lat:int32 ×1e5][lon:int32 ×1e5][minutesSince2026:uint32][device:4B hash][resIdx/status:2B][text:UTF-8 ≤ N]
→ base64url with the prefix "SOS1:"
```

Without text ≈ 22 bytes → ~32 characters. With short text it still fits in a 160-character SMS.

---

## 6. Functional parts

### F1. PWA shell and design system
- [ ] Monorepo, Vite + React + TS, Tailwind, ESLint/Prettier
- [ ] `commitlint` (`@commitlint/config-conventional`) + `husky` `commit-msg` hook, so non-conventional commits are rejected locally
- [ ] `vite-plugin-pwa`: manifest, icons, precache (app, `warsaw.pmtiles`, `poi.geojson`, fonts)
- [ ] Status indicator: "Online / Offline / Synchronizacja / N w kolejce" (EN: "Online / Offline / Syncing / N queued")
- [ ] Design tokens: contrast ≥ WCAG AA (AAA for body text preferred), buttons ≥ 56 px, icon + label, no small grey text
- [ ] Theme follows the phone by default (System / Light / Dark in settings); battery saver and HQ always dark
- [ ] i18n: **Polish (default)** and **English**; language switch in settings; every string via i18n keys
- [ ] Install-to-home-screen prompt ("Zainstaluj SOSok" / "Install SOSok")

### F2. Offline map and resources
- [ ] Script `scripts/fetch-osm.ts`: Overpass → `poi.geojson` (water: `amenity=drinking_water`, `man_made=water_well`; meds: `amenity=pharmacy`; hospital: `amenity=hospital`; shelter: `amenity=shelter`, `emergency=assembly_point`; power: manually added points)
- [ ] Manually add several Warsaw oligocene wells (from district lists)
- [ ] `pmtiles extract` for Warsaw (limit `--maxzoom` to keep the file small)
- [ ] MapLibre with the pmtiles protocol, layers per resource type, status colours (green/yellow/red/grey)
- [ ] Large filter buttons: "Woda", "Prąd", "Leki", "Schron" (EN: "Water", "Power", "Meds", "Shelter")
- [ ] "Nearest": list of the 3 nearest working points with distance and direction (offline, Turf)
- [ ] Resource card: status, "confirmed X min ago by N people", buttons "Działa / Kolejka / Pusto" (EN: "Working / Queue / Empty")
- [ ] Status "ageing": confidence drops over time; past a threshold the status is shown as uncertain

### F3. Resident report
- [ ] Report screen: grid of 6–8 large categories with icons → confirm location → "Send" (≤ 2 taps after opening)
- [ ] SOS: 2-second long press (prevents accidental triggers), severity 3, top priority
- [ ] Geolocation on demand (not continuous), manual adjustment by tapping the map
- [ ] Optional: short text, photo (compressed to a thumbnail ≤ 10 KB)
- [ ] "My reports": status of each (queued → sent → verified → in progress → resolved)
- [ ] No network: choose "Send via SMS" / "Show QR" / wait

### F4. Local data and sync engine
- [ ] Dexie schema: `resources`, `reports`, `incidents`, `tasks`, `oplog`, `outbox`, `meta`
- [ ] HLC (generate, update on receive, compare)
- [ ] `applyOp` / `materialize`: deterministic application of operations per rules in 5.2
- [ ] Outbox with a priority queue (SOS first), packets ≤ 32 KB, compression
- [ ] Connectivity detector: `navigator.onLine` + ping to `/api/health` with exponential backoff
- [ ] Delta sync by `cursor`, idempotent (unique `opId`)
- [ ] Photos in a separate request and only on a good connection
- [ ] Device identity: Ed25519 key in IndexedDB, `deviceId` = hash of the public key
- [ ] Server: Fastify + SQLite, tables `ops`, `entities`, `devices`, `broadcasts`
- [ ] "Conflicts" screen (for the demo): show both versions and why this record won

### F5. Alternative channels
- [ ] **Phone-to-phone QR:** the sender shows an animated QR with all operations the receiver lacks (or the whole outbox), the receiver scans with the camera → `importOps` → confirmation "Received 37 changes"
- [ ] Two-way exchange: after receiving, the receiver shows its own QR in return
- [ ] **SMS:** `encodeCompact` → `sms:+48…?body=SOS1:…` (opens the system SMS app with the text prefilled)
- [ ] Server: `/api/sms/inbound` receives the webhook from Android SMS Gateway → decodes → Op
- [ ] "Your report weighs N bytes" screen (wow effect)
- [ ] **P2 "Eter":** HQ encodes a signed `Broadcast` as sound with ggwave, phones listen through the microphone, verify the signature, show the alert; forged packets are rejected

### F6. Threat verification
- [ ] Clustering: same category + radius (default 150 m; 400 m for `flood`) + time window (30 min; 3 h for infrastructure) → `Incident`
- [ ] Credibility scoring `credibility ∈ [0,1]`:
  - independent devices in the cluster (diminishing returns: 1 → 0.35, 2 → 0.6, 3+ → 0.8+)
  - author reputation (share of their past reports that were confirmed)
  - author GPS distance from the event location (far → less trust)
  - photo present
  - "Outdated / False" votes
  - time decay (half-life depends on category)
  - confirmation by volunteer/staff → 1.0
- [ ] Status thresholds: `<0.3 unverified`, `0.3–0.7 probable`, `>0.7 confirmed`
- [ ] Anti-spam: per-device report rate limit, sharp reputation drop for mass reports from one device
- [ ] Incident priority: severity × credibility × number of people nearby (shelters/hospitals within radius)
- [ ] Pure functions in `packages/shared/verification`, so they run on the server and offline on the HQ laptop

### F7. HQ dashboard `/sztab`
- [ ] Left column: incident queue by priority (category, credibility %, report count, "last X min ago")
- [ ] Map: clusters, report heatmap, resources with statuses
- [ ] One-click actions: "Confirm", "False alarm", "Assign volunteer", "Resolved"
- [ ] Incident details: all reports, why it has this credibility (score breakdown — transparency for the jury)
- [ ] Announcements: "Broadcast message" (alert / resource update) → signed `Broadcast`
- [ ] Situation counters: active incidents, % of working water points, shelter occupancy
- [ ] Large font, readable from a projector
- [ ] Dashboard UI also in PL (default) and EN

### F8. Volunteer mode `/wolontariusz`
- [ ] List of nearby tasks, sorted by priority and distance
- [ ] "I'll take it" → "Done" (state lattice, works offline)
- [ ] On-site resource status confirmation (stronger credibility signal)
- [ ] "Hand data over to HQ" button → QR exchange (F5)

### F9. Energy saving and resilience
- [ ] "Battery and data saver" mode (one switch): GPS on demand only, batched sync every N minutes, no map animations, dark theme, no photos, deltas only
- [ ] Battery level in the top bar and a tip (Battery API where available — Chrome/Android); the saver turns on by itself below 20% and off again when charging
- [ ] Error handling: the app never shows a blank screen; error boundary + recovery from IndexedDB

### F10. Demo data and simulation
- [ ] Scenario "Blackout in Mokotów": 150–250 reports, including duplicates (clusters), 5–10 fakes, 2–3 SOS
- [ ] Simulator script `scripts/simulate.ts`: generates reports from "virtual devices" with realistic GPS and time spread
- [ ] Dashboard button (dev only) "Replay scenario"
- [ ] Conflict demo set: two operations on the same resource from different devices

### F11. Documentation, tests, presentation
- [ ] README: problem, solution, screenshots, how to run, **list of technologies used** (mandatory per the rules)
- [ ] `docs/ARCHITECTURE.md`: diagram, op-log, merge rules, SMS/QR format, scoring
- [ ] Vitest tests: HLC, `applyOp` (commutativity and idempotency: any order of operations → same state), codec round-trip, scoring
- [ ] 5-minute presentation + demo script + backup demo video
- [ ] Honest "Limitations and roadmap" section (Meshtastic, native Android wrapper, integration with PSP "Gdzie się ukryć" shelter data)

---

## 7. Split into 4 modules (agents)

Split principle: each module owns **its own folders**, so agents do not conflict in git. Interaction happens only via `packages/shared` (types, functions) and the HTTP API.

```
sosok/
├─ packages/shared/        M2 (contracts, HLC, merge) — codec by M4, verification/* by M3
│  ├─ src/types.ts         M2
│  ├─ src/hlc.ts           M2
│  ├─ src/merge.ts         M2
│  ├─ src/codec.ts         M4
│  └─ src/verification/    M3
├─ apps/web/
│  ├─ src/ui/              M1 (design system, layout, i18n)
│  ├─ src/i18n/pl.json     M1 (default) — every module adds its own keys
│  ├─ src/i18n/en.json     M1 — every module adds its own keys
│  ├─ src/features/map/    M1
│  ├─ src/features/report/ M1
│  ├─ src/features/volunteer/ M1 (UI) + M3 (task logic)
│  ├─ src/data/            M2 (Dexie, sync engine, hooks for UI)
│  ├─ src/channels/        M4 (QR, SMS, sound)
│  └─ src/features/staff/  M3 (dashboard /sztab)
├─ apps/server/            M2 (API, SQLite), M3 (verification worker), M4 (SMS inbound)
├─ scripts/                M1 (fetch-osm), M3 (simulate)
└─ docs/                   M4
```

### M1 — "Obywatel" (Resident): PWA, map, reporting, UX
**Goal:** a resident with no instructions finds water within 10 seconds and sends a report in 2 taps; everything works in airplane mode.

Functional parts: **F1, F2, F3, F9**, UI for **F8**.

| Prio | Task |
|---|---|
| P0 | `apps/web` scaffold, Tailwind, routing, layout, design tokens, i18n setup (PL default, EN) |
| P0 | Root tooling: pnpm workspace, ESLint/Prettier, `commitlint` + `husky` commit-msg hook (§9.1) |
| P0 | `vite-plugin-pwa`, precache, verify offline start in airplane mode |
| P0 | `fetch-osm.ts` → `poi.geojson`; `warsaw.pmtiles`; MapLibre with resource layers |
| P0 | "Nearest" (3 nearest working points), resource card with status buttons |
| P0 | Report flow ≤ 2 taps, SOS by long press, "My reports" |
| P1 | Online/Offline/queue indicator, "No network → SMS / QR" screen (buttons lead to M4) |
| P1 | Volunteer UI: task list, "I'll take it / Done", resource confirmation |
| P1 | Battery and data saver, system/light/dark theme |
| P1 | Language switch PL/EN; check every screen in both languages (no overflowing Polish labels) |
| P2 | Micro-interactions, 3-screen onboarding, accessibility (screen reader labels) |

**Depends on:** M2 — data hooks (`useResources`, `useReports`, `submitReport`, `useSyncStatus`). Until they exist, works on mocks with the same types.
**Done when:** in airplane mode on Android and iPhone the app opens, shows the map and the nearest water, and a report appears in "My reports" as "queued".

### M2 — "Rdzeń" (Core): data, sync, server
**Goal:** a reliable local-first engine: nothing is lost, conflicts merge predictably, traffic is minimal.

Functional parts: **F4**, contracts **§5**, server.

| Prio | Task |
|---|---|
| P0 | **First:** `packages/shared/types.ts` + zod schemas + function stubs; commit to `main` so others can start |
| P0 | HLC, `applyOp`/`materialize` per rules in 5.2, commutativity and idempotency tests |
| P0 | Dexie schema, outbox, UI hooks (`useResources`, `useReports`, `useTasks`, `useIncidents`, `submitReport`, `updateResourceStatus`, `useSyncStatus`) |
| P0 | Fastify + SQLite: `/api/sync`, `/api/health`; static file serving |
| P0 | Sync engine: priority queue, packets ≤ 32 KB, compression, backoff, cursors |
| P1 | Device identity (Ed25519), signing operations/reports, server-side verification |
| P1 | Channel API: `importOps(ops)` / `exportOpsSince(peerVector)` — used by M4 for QR |
| P1 | "Conflicts" screen/component for the demo (two versions + explanation of the rule) |
| P1 | HTTPS deployment (Fly.io / Render or Cloudflare Tunnel) |
| P2 | Live dashboard updates (SSE), photo endpoint with size limit |

**Depends on:** nobody (starts first).
**Done when:** two phones make offline changes → network comes back → both phones and the server have identical state; merge tests are green.

### M3 — "Sztab" (HQ): verification, dashboard, tasks, simulation
**Goal:** turn a chaotic stream of reports into a clear incident queue with credibility, and close the loop to response.

Functional parts: **F6, F7**, logic for **F8**, **F10**.

| Prio | Task |
|---|---|
| P0 | `verification/cluster.ts`: clustering (category + radius + time) → `Incident` |
| P0 | `verification/score.ts`: credibility scoring, status thresholds, priority; unit tests |
| P0 | Verification worker on the server (recomputes incidents after each sync) |
| P0 | Dashboard `/sztab`: incident queue, map with clusters, actions "Confirm / False alarm / Assign / Resolved" |
| P0 | Tasks: create from an incident, assign to a volunteer, state lattice |
| P0 | `scripts/simulate.ts` + scenario "Blackout in Mokotów" (duplicates, fakes, SOS) |
| P1 | Score explanation in incident details ("3 independent devices +45%, photo +10%…"), in PL and EN |
| P1 | Anti-spam and device reputation |
| P1 | Situation counters: % of working water points, shelter occupancy, active SOS |
| P1 | "Broadcast message" in the dashboard → `Broadcast` (UI; the sound channel is M4) |
| P2 | Heatmap, text similarity (trigrams) for merging `other` category reports |

**Depends on:** M2 — types and `/api/sync`; until then works with data from `simulate.ts`.
**Done when:** 200 simulated reports become ~30–40 incidents, fakes stay `unverified`, HQ assigns a task and the volunteer sees it on their phone.

### M4 — "Kanały" (Channels & presentation): QR, SMS, sound, docs, pitch
**Goal:** data gets through even with no network at all, and the jury sees and understands it.

Functional parts: **F5, F11**, `codec.ts`.

| Prio | Task |
|---|---|
| P0 | `codec.ts`: `encodeCompact`/`decodeCompact` + round-trip tests; show size in bytes |
| P0 | Phone-to-phone QR: animated QR (send/receive) on top of `exportOpsSince`/`importOps` from M2; **test on two real phones as early as possible** |
| P0 | SMS: `sms:` button with prefilled text; `/api/sms/inbound` on the server; set up Android SMS Gateway on a spare phone |
| P0 | README with list of technologies, how to run, screenshots |
| P1 | `docs/ARCHITECTURE.md` (diagram, op-log, merge rules, SOS1 format, scoring — together with M2/M3) |
| P1 | 5-minute presentation + demo script (see §8) + backup video |
| P1 | Two-way QR exchange and "Received N changes" screen |
| P2 | "Eter": ggwave transmission of a signed `Broadcast`, microphone reception, rejection of unsigned packets; test via Bluetooth speaker and walkie-talkie |
| P2 | "Deployment and roadmap" section: Meshtastic/LoRa, native Android wrapper, integration with PSP "Gdzie się ukryć" |

**Depends on:** M2 (`importOps`/`exportOpsSince`, types), M1 (entry buttons on the "No network" screen).
**Done when:** a report from a phone with no network reaches HQ via QR and via SMS; README and presentation are ready.

---

## 8. Demo script (5 minutes)

1. **Hook:** "28 April 2025, Spain: mobile internet died within 2 hours. September 2024, Kłodzko: the mayor learned about the flood from a journalist."
2. **Airplane mode:** a resident opens SOSok → map, "Nearest water 240 m" → taps "Empty" → report queued.
3. **Verification:** run the scenario → at HQ 200 reports become 35 incidents; three reports of the same event merge, credibility 82% → "Confirmed"; a fake from the other side of the city stays grey.
4. **No network at all:** a volunteer hands data to HQ via phone-to-phone QR; then an SOS goes out as an SMS "SOS1:…" — "Your report weighs 38 bytes".
5. **Conflict:** two offline phones changed the same water point and shelter occupancy → network returns → show the result and the rule (LWW for status, sum for the counter).
6. **Response:** HQ assigns a volunteer → task appears on the volunteer's phone → "Done" → status updates on the resident's phone.
7. **Bonus (if ready):** the laptop "sings" → jury phones receive a signed announcement with no network.
8. **Deployment:** PWA with no app store, open OSM data, server on a laptop/RPi at HQ, SMS gateway on an old Android phone.

Present the UI in Polish; switch to English once on stage to show the language toggle.

---

## 9. Collaboration rules for agents

- Each agent works on its own branch (`m1-obywatel`, `m2-rdzen`, `m3-sztab`, `m4-kanaly`) and changes only its own folders (§7). Merge into `main` via small PRs.
- Only M2 changes `packages/shared/src/types.ts`; others propose changes to M2.
- Until another module is ready, use mocks with the same types (`apps/web/src/mocks/`).
- All UI text goes through i18n keys; every new key is added to **both** `pl.json` and `en.json`. Default language is Polish.
- Code, comments, commit messages and docs are in English.
- Add every new dependency/technology to the README immediately (required by the rules).
- Every pure function in `shared` has a test.
- Do not add features not in this plan until all P0 tasks of your module are done.

### 9.1 Commits: Conventional Commits (mandatory)

Every commit follows [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/):

```
<type>(<scope>): <short summary in imperative mood, lowercase, no period>

[optional body: what and why]

[optional footer: BREAKING CHANGE: ..., Refs: #12]
```

**Types:** `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

**Scopes** (use the area you touched):

| Scope | Area | Usual owner |
|---|---|---|
| `web` | PWA shell, layout, design system | M1 |
| `map` | offline map, resources | M1 |
| `report` | resident report flow | M1 |
| `i18n` | PL/EN translations | everyone |
| `shared` | types, HLC, merge | M2 |
| `sync` | sync engine, outbox, Dexie | M2 |
| `server` | Fastify API, SQLite | M2 |
| `verification` | clustering, scoring | M3 |
| `staff` | HQ dashboard `/sztab` | M3 |
| `volunteer` | volunteer mode | M1 / M3 |
| `sim` | demo scenario, simulator | M3 |
| `codec` | SOS1 compact format | M4 |
| `channels` | QR, SMS, sound | M4 |
| `docs` | README, ARCHITECTURE, plan | M4 |
| `deps`, `ci` | dependencies, tooling | anyone |

**Examples:**

```
feat(map): show 3 nearest working water points offline
fix(sync): keep outbox order when a batch is rejected
test(shared): cover merge commutativity for PN-counter
feat(channels)!: switch QR payload to deflate

BREAKING CHANGE: receivers on the old format must update
docs(plan): add conventional commits rules
```

**Rules:**
- One logical change per commit; small commits are better than one big one.
- Summary ≤ 72 characters, English, imperative ("add", not "added").
- Breaking change to a shared contract → `!` after the scope and a `BREAKING CHANGE:` footer, and tell the other modules.
- The `commit-msg` hook (commitlint) rejects anything that does not match. Do not bypass it with `--no-verify`.

### 9.2 No AI co-authors

AI agents must **not** appear as commit or PR co-authors. Commits are authored only by the team member running the agent.

- No `Co-Authored-By:` trailers for AI tools, no "Generated with …" lines in commits or PR descriptions, no session links.
- The repo ships `.claude/settings.json` with attribution turned off for Claude Code. Do not override it locally.
- Using another agent (Cursor, Copilot, Codex, Aider…)? Turn off its co-author / attribution option before the first commit.
- Before pushing, check with `git log --format='%an <%ae>%n%b' -5` that there are no AI trailers.

## 10. Definition of Done for the whole project

- [ ] All P0 tasks of the four modules work together on the HTTPS deployment
- [ ] Full loop report → incident → task → done → status on the resident's phone
- [ ] Offline start in airplane mode on Android and iPhone
- [ ] QR and SMS channels shown live
- [ ] Conflict demo + green merge tests
- [ ] UI complete in Polish (default) and English
- [ ] README with technologies, ARCHITECTURE.md, presentation, backup video
