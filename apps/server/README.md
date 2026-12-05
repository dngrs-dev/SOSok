# @sosok/server: HQ server

Fastify + SQLite. Stores the append-only op-log, merges it into entities with the same rules as the phones (`@sosok/shared`), serves the sync API and the built PWA.

## Run locally

```bash
pnpm install
pnpm --filter @sosok/server dev      # watch mode, http://localhost:8787
```

| Env           | Default                         | Meaning                                                                                 |
| ------------- | ------------------------------- | --------------------------------------------------------------------------------------- |
| `PORT`        | `8787`                          | HTTP port                                                                               |
| `HOST`        | `0.0.0.0`                       | bind address                                                                            |
| `DB_PATH`     | `apps/server/data/sosok.sqlite` | SQLite file (created on start)                                                          |
| `STATIC_DIR`  | `apps/web/dist`                 | built PWA, served with SPA fallback if it exists                                        |
| `HQ_SEED`     | –                               | base64 32-byte seed of the HQ Ed25519 key (otherwise generated once and kept in the DB) |
| `STAFF_TOKEN` | –                               | required in `x-staff-token` for `POST /api/broadcast` (unset = open, local demo only)   |
| `LOG_LEVEL`   | `info`                          | pino log level                                                                          |

Generate an `HQ_SEED`: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.

## API

| Method | Path                        |                                                                                                                                                                                    |
| ------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/health`               | `{ ok, time, version }`, used by the connectivity detector                                                                                                                         |
| `POST` | `/api/sync`                 | `{ deviceId, cursor, ops, publicKey? }` → `{ cursor, ops, more, accepted, rejected }`. Ops ≤ 32 KB per request, body may be gzip (`Content-Encoding: gzip`). Idempotent by `opId`. |
| `GET`  | `/api/hq`                   | `{ deviceId, publicKey }`, the HQ key phones pin to verify broadcasts                                                                                                              |
| `GET`  | `/api/broadcasts?since=seq` | signed staff announcements after `seq`                                                                                                                                             |
| `POST` | `/api/broadcast`            | staff: `{ kind, payload }` → signed `Broadcast`                                                                                                                                    |

Signature policy: once a device has sent its `publicKey`, every op it authors must carry a valid Ed25519 signature. Ops relayed for unknown devices (QR courier, SMS) are accepted unsigned.

## Extension points for other modules

**M3, verification worker.** `app.verification` matches the worker's `VerificationStore`:

```ts
attachVerificationWorker(app, app.verification);
```

- `read()` → `{ reports, resources, previousIncidents, reviews, volunteerConfirmations, histories }`. Resources are the OSM points from `poi.geojson` (option `poiPath`, default `<STATIC_DIR>/data/poi.geojson`) with all received ops layered on top. `reviews` come from staff decisions (`manualStatus`), `volunteerConfirmations` from tasks marked `done`, `histories` (author reputation per deviceId) from reviewed incidents.
- `replaceIncidents(incidents)` writes only the fields that changed, as HQ-signed ops, so incidents sync to every phone. It never overwrites a staff decision.

Do not call `replaceIncidents` from inside `store.onOpsAdded` without a guard: its own ops trigger the listener again. Recomputing after `/api/sync` responses (or with a debounce) is safe.

**M4, SMS intake.** `app.importOps(ops)` validates, checks signatures and stores ops from any channel, idempotently:

```ts
await app.register(async (scope) =>
  registerSmsInbound(scope, { secret, importOps: async (ops) => app.importOps(ops) }),
);
```

**Anything else.** Create ops with the factories from `@sosok/shared` and `app.hq.commit(ops)`: it signs them with the HQ key and orders them after every op the server has seen, so they sync to all phones like any other change.

## Deploy (HTTPS)

Phones only enable the Service Worker, camera and GPS over HTTPS. Whatever you pick, two things matter for the demo:

- **A stable URL.** The installed PWA, its offline cache and its IndexedDB (reports, outbox, device key) belong to one origin. If the URL changes, phones start from zero: reinstall, new device id, queued ops left behind on the old origin. Prepare the phones on the URL you will present on.
- **`STAFF_TOKEN` set** whenever the server is reachable from the internet; without it anyone can post staff broadcasts.

| Option                  | URL                          | Live updates (SSE)        | Needs                               |
| ----------------------- | ---------------------------- | ------------------------- | ----------------------------------- |
| Quick tunnel            | random, new on every restart | no, phones poll every 5 s | nothing (cloudflared)               |
| Named Cloudflare tunnel | stable, your domain          | yes                       | Cloudflare account + a domain on it |
| Fly.io                  | stable `*.fly.dev`           | yes                       | Fly account (card)                  |

Recommendation: quick tunnel for development and testing on phones; a named tunnel (HQ laptop story: "the server runs on a laptop at HQ") or Fly.io for the demo itself.

**Quick tunnel** (HQ laptop / Raspberry Pi, no account):

```bash
STAFF_TOKEN=… pnpm serve   # build the PWA, start the server on :8787
pnpm tunnel                # prints https://<random>.trycloudflare.com
```

Quick tunnels do not pass Server-Sent Events; the sync engine notices (no `hello` within 5 s) and polls every 5 s instead of 15 s. Measured over a quick tunnel: a status change on one phone reached another in about 4 s.

**Named Cloudflare tunnel** (stable URL, SSE works):

```bash
cloudflared tunnel login                        # once, picks the domain
cloudflared tunnel create sosok                 # once
cloudflared tunnel route dns sosok sosok.example.org
STAFF_TOKEN=… pnpm serve
cloudflared tunnel run --url http://localhost:8787 sosok
```

**Fly.io** (Warsaw region, `fly.toml` in the repo root):

```bash
fly launch --no-deploy --copy-config
fly volumes create sosok_data --region waw --size 1
fly secrets set HQ_SEED=… STAFF_TOKEN=…
fly deploy
```

**Docker** (any host; the image builds the PWA and serves it with the API):

```bash
docker build -t sosok .
docker run -p 8080:8080 -v sosok-data:/data -e STAFF_TOKEN=… sosok
```

The server looks up static files per request, so `pnpm --filter @sosok/web build` while it runs is picked up without a restart.
