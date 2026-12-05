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

## App start (M1)

```ts
await seedResources(poiFeatures.map(toResource)); // from poi.geojson, safe on every start
syncEngine.start(); // HTTP sync + live SSE updates
// battery saver:
syncEngine.setInterval(5 * 60_000);
syncEngine.setLive(false);
```

The API origin defaults to the PWA's own origin; set `VITE_API_URL` for a separate server in dev.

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
| `useBroadcasts(limit?)` | verified staff announcements                                                                                     |
| `useSyncStatus()`       | `{ connection: 'online' \| 'offline' \| 'syncing', queued, lastSyncAt?, lastError? }`                            |
| `useDeviceId()`         | this device's id                                                                                                 |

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
