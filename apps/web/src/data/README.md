# Data layer (`src/data`): M2

Local-first: the UI only reads and writes IndexedDB (Dexie). The network is a background detail handled by `syncEngine`.

```ts
import {
  syncEngine,
  seedResources,
  useResources,
  useResource,
  useMyReports,
  useReports,
  useIncidents,
  useTasks,
  useConflicts,
  useCounterMerges,
  useBroadcasts,
  useSyncStatus,
  useDeviceId,
  submitReport,
  updateResourceStatus,
  changeOccupancy,
  createTask,
  assignTask,
  takeTask,
  completeTask,
  cancelTask,
  decideIncident,
  putIncident,
  importOps,
  exportOpsSince,
  getPeerVector,
  importBroadcast,
} from './data';
```

## App start and the UI seam (`src/api.ts`)

The screens import data only from `src/api.ts`. It is backed by this layer and keeps the shapes the screens were built with (see `compat.ts`). On import it:

- seeds `poi.geojson` as resource bases (`seedResources`, safe on every start),
- starts `syncEngine` (HTTP sync + live SSE hints),
- follows the battery saver setting: 5-minute batches without SSE, otherwise 15 s + SSE.

The API origin defaults to the PWA's own origin; set `VITE_API_URL` for a separate server in dev.

If SSE is swallowed by a proxy (Cloudflare quick tunnels do this), the engine notices the missing `hello` within 5 s and polls every 5 s instead.

## Hooks

All hooks are live queries: they re-render when data changes, whatever the source (this device, server, QR scan). They return `undefined` while loading.

| Hook                    | Returns                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `useResources(types?)`  | `Resource[]`, optionally filtered by type                                                                        |
| `useResource(id)`       | one `Resource`                                                                                                   |
| `useMyReports()`        | this device's reports with `progress`: `queued` / `sent` / `verified` / `in_progress` / `resolved` / `dismissed` |
| `useReports()`          | all reports, newest first                                                                                        |
| `useIncidents()`        | incidents, highest priority first (HQ)                                                                           |
| `useTasks({ mine? })`   | tasks, highest priority first; `mine` = assigned to this device                                                  |
| `useConflicts(limit?)`  | recent merge conflicts (demo screen; use `explainConflict` from `@sosok/shared`)                                 |
| `useCounterMerges()`    | counters merged from several devices, with each device's share                                                   |
| `useBroadcasts(limit?)` | verified staff announcements                                                                                     |
| `useSyncStatus()`       | `{ connection: 'online' \| 'offline' \| 'syncing', queued, lastSyncAt?, lastError? }`                            |
| `useDeviceId()`         | this device's id                                                                                                 |

### Writing your own live query

Read through `core.liveQuery`, never `await core.init()` inside `useLiveQuery`:

```ts
const open = useLiveQuery(() =>
  core.liveQuery((db) => db.tasks.where('state').equals('open').toArray()),
);
// Need this device's id inside the query? `await core.liveDeviceId()`.
```

Awaiting a promise Dexie did not create (like `core.init()` on app start) makes Dexie lose track of what the query read: the hook shows its first result and never updates again.

## Conflicts screen

`/konflikty` (and `/wolontariusz/konflikty`, linked from settings) shows each conflict with both versions, the device and time of each, the winner and why, merged counters per device, and a legend of the merge rules. Demo: two phones in airplane mode set different statuses for the same point, then reconnect; both phones show the same winner.

## Actions

| Action                                                                                             | Who                                            |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `submitReport({ category, severity, lat, lon, text?, resourceId?, resourceStatus?, photoThumb? })` | resident (M1). SOS = severity 3, sent first    |
| `updateResourceStatus(id, 'ok' \| 'queue' \| 'empty' \| …)`                                        | resident / volunteer                           |
| `changeOccupancy(id, ±n)`                                                                          | volunteer at a shelter                         |
| `createTask`, `assignTask(taskId, deviceId)`, `cancelTask`                                         | HQ (M3)                                        |
| `takeTask`, `completeTask`                                                                         | volunteer                                      |
| `decideIncident(id, 'confirmed' \| 'false_alarm' \| 'resolved')`                                   | HQ (M3), overrides scoring                     |
| `putIncident(incident)`                                                                            | M3, if incidents are computed on the HQ laptop |

## Channels (M4)

```ts
// Sender: everything the receiver lacks (two-way), or the whole outbox (courier).
const ops = await exportOpsSince(peerVectorFromReceiver); // or exportOpsSince()
// Receiver:
const { added, duplicates, rejected } = await importOps(ops, 'qr'); // "Odebrano 37 zmian"
// Sound / any channel, staff announcements (signature checked against the pinned HQ key):
await importBroadcast(packet, 'sound'); // 'added' | 'duplicate' | 'rejected'
```

Imported ops are validated, merged idempotently and queued, so a volunteer's phone forwards them to HQ at its next sync.

```bash
pnpm --filter @sosok/web test   # fake-indexeddb + the real server in-process
```
