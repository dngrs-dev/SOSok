# @sosok/shared: contracts, HLC, merge

One TypeScript package used by the PWA and the server, so merge logic is written and tested once. Owner: **M2** (`codec.ts` by M4, `verification/` by M3).

| File          | What                                                                                                        |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| `types.ts`    | Entities, `Op`, sync API types (PLAN.md §5). Change only via M2.                                            |
| `schemas.ts`  | Zod schemas mirroring `types.ts` (validated at every trust boundary)                                        |
| `hlc.ts`      | Hybrid Logical Clock: `HlcClock`, `compareHlc`, `tickHlc`, `receiveHlc`                                     |
| `merge.ts`    | `applyOp` / `mergeOp` / `materialize`: merge rules, conflict detection                                      |
| `project.ts`  | merged record → `Resource` / `Task` / `Incident` / `Report`                                                 |
| `ops.ts`      | op factories: `reportOp`, `resourceStatusOps`, `occupancyOp`, `putOp`, `taskStateOps`, `incidentDecisionOp` |
| `validate.ts` | `validateOp` / `partitionValidOps` for ops from any channel                                                 |
| `sync.ts`     | send order (SOS first), `takeBatch` ≤ 32 KB, `backoffDelay`, peer vectors                                   |
| `crypto.ts`   | Ed25519 device keys, `deviceIdFromPublicKey`, `signOp`/`verifyOp`, `signBroadcast`/`verifyBroadcast`        |
| `progress.ts` | "My reports" progress: queued → sent → verified → in_progress → resolved                                    |
| `explain.ts`  | `explainConflict` for the conflicts demo screen                                                             |

## Ops

Every change is an `Op` with a ULID `opId` (replays are ignored) and an HLC `hlc` (`wallMs:counter:deviceId`, zero-padded so string order = time order).

```ts
{ opId, hlc, deviceId, entity: 'resource', entityId: 'osm:node/1',
  field: 'status', kind: 'lww', value: 'empty', priority: 1, sig }
```

Without `field`, an `lww` op is a _put_: every key of `value` is merged with that field's registered rule (so `{ state: 'open' }` inside a put still goes through the task lattice).

## Merge rules

| Data                                                    | Kind      | Rule                                                                                         |
| ------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------- |
| plain fields (`status`, `name`, `title`, `priority`, …) | `lww`     | per-field last-writer-wins by HLC; tie → higher deviceId                                     |
| `Resource.occupancy`                                    | `counter` | PN-counter: sum of deltas, each op counted once                                              |
| `Resource.confirmations`                                | `gset`    | grow-only set; stored per status as `confirmations.<status>`, only the current status counts |
| `Task.state`                                            | `state`   | lattice `open < taken < done`; `cancelled` is terminal                                       |
| `Report`                                                | `append`  | immutable; the first write (lowest HLC) is kept                                              |
| `Incident.manualStatus`                                 | `lww`     | staff decision; overrides the automatic `status`                                             |

The registry is `FIELD_KINDS` in `merge.ts`; ops whose kind does not match are ignored (and rejected by `validateOp`). All rules are commutative, associative and idempotent. `merge.test.ts` checks that 50 random orders of a mixed workload, with replays, give identical state.

## Using it

```ts
import { HlcClock, putOp, materialize, projectTask } from '@sosok/shared';

const clock = new HlcClock(deviceId);
const ctx = { deviceId, nextHlc: () => clock.next() };
const op = putOp(ctx, 'task', taskId, { title: 'Dowieź wodę', priority: 5, state: 'open' });
const task = projectTask(materialize([op]).get(`task/${taskId}`)!);
```

On phones, use the data layer in `apps/web/src/data` instead of creating ops by hand.

```bash
pnpm --filter @sosok/shared test
```
