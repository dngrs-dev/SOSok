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
| `STAFF_TOKEN` | –                               | required in `x-staff-token` for staff endpoints (unset = open, local demo only)         |
| `SMS_SECRET`  | –                               | signing key of the SMS Gateway for Android webhook; enables `POST /api/sms/inbound`     |
| `LOG_LEVEL`   | `info`                          | pino log level                                                                          |

Generate an `HQ_SEED`: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.

## API

| Method | Path                        |                                                                                                                                                                                                                                          |
| ------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/health`               | `{ ok, time, version }`, used by the connectivity detector                                                                                                                                                                               |
| `POST` | `/api/sync`                 | `{ deviceId, cursor, ops, publicKey?, lowData? }` → `{ cursor, ops, more, accepted, rejected }`. `lowData` leaves other people's photos out. Ops ≤ 32 KB per request, body may be gzip (`Content-Encoding: gzip`). Idempotent by `opId`. |
| `GET`  | `/api/hq`                   | `{ deviceId, publicKey }`, the HQ key phones pin to verify broadcasts                                                                                                                                                                    |
| `GET`  | `/api/broadcasts?since=seq` | signed staff announcements after `seq`                                                                                                                                                                                                   |
| `POST` | `/api/broadcast`            | staff: `{ kind, payload }` → signed `Broadcast`                                                                                                                                                                                          |
| `GET`  | `/api/broadcasts/:seq/eter` | the announcement as a signed Eter sound packet (≤ 140 bytes, base64) for ggwave                                                                                                                                                          |
| `GET`  | `/api/staff`                | `{ required, staff }`: whether a staff key is needed and whether the sent `x-staff-token` works                                                                                                                                          |
| `GET`  | `/api/volunteers`           | staff: `{ deviceIds }` for devices currently available for assignment                                                                                                                                                                    |
| `GET`  | `/api/verification`         | `{ computedAt, limitedReportCount, breakdowns }`: score breakdown per incident from the worker's last run, for the dashboard                                                                                                             |
| `POST` | `/api/demo/replay`          | staff: replays the "Blackout in Mokotów" scenario (200 report ops) and recomputes incidents → `{ reports, added, incidents, fakeReportIds }`                                                                                             |
| `POST` | `/api/sms/inbound`          | SMS gateway webhook (HMAC-SHA256 in `x-signature` over body + `x-timestamp`): an `SOS1:` message → a report op with a retry-stable id                                                                                                    |

Signature policy: once a device has sent its `publicKey`, every op it authors must carry a valid Ed25519 signature. Ops relayed for unknown devices (QR courier, SMS) are accepted unsigned.

Staff policy (PLAN.md §5.2): incident decisions and incident writes, task creation, assignment and cancelling are accepted only from HQ (ops signed by the HQ key) or from a staff device. A device becomes staff when it calls `/api/sync` with a valid `x-staff-token`; the list is kept in the `meta` table. Everyone else gets `rejected: [{ reason: 'staff only' }]`. Without `STAFF_TOKEN` every device is staff.

Volunteer availability uses the optional signed `volunteerPresence` field in `POST /api/sync`. HQ acknowledges it with `volunteerPresenceHlc` and keeps the newest opt-in or opt-out per device in SQLite. This registration gives no staff permissions.

Ops stamped more than 24 h in the future (a phone with a wrong clock) are rejected, so they cannot win every last-writer-wins field.

## Extension points for other modules

**Verification worker (M3).** `buildApp` starts it (option `verificationWorker: { debounceMs, intervalMs } | false`). It recomputes incidents 300 ms after ops arrive from any channel and every 5 min for time decay. It ignores the incident ops it wrote itself, so it never loops. Credibility and priority are stored to two decimals, so decay does not send every incident to every phone on each run. `app.verification` is its data source:

- `read()` → the `verifyIncidents` input without `now`. Resources are the OSM points from `poi.geojson` (option `poiPath`, default `<STATIC_DIR>/data/poi.geojson`) with all received ops layered on top. Reviews, volunteer confirmations and author reputation come from `verificationSignals` in `@sosok/shared`, the same function the dashboard uses offline.
- `replaceIncidents(incidents)` writes only the fields that changed, as HQ-signed ops, so incidents sync to every phone. It never overwrites a staff decision.
- `setDemoSignals()` keeps the scenario's simulated history and author positions (only the replay uses it).

**SMS intake (M4).** With `SMS_SECRET` set, [src/sms/inbound.ts](src/sms/inbound.ts) is registered in its own scope, because it reads the raw body to check the signature. It turns each `SOS1:` message into a report op and passes it to `app.importOps`, the path every channel uses. Other texts sent to the gateway number are ignored.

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
| Render                  | stable `*.onrender.com`      | yes                       | Render account (card for a disk)    |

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
fly secrets set HQ_SEED=… STAFF_TOKEN=… SMS_SECRET=…
fly deploy
```

**Render** (Docker web service, `Dockerfile` in the repo root):

1. Make the HQ key seed once and keep it: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
2. New → Web Service → this GitHub repo. Runtime **Docker**, region **Frankfurt**, health check path `/api/health`.
3. Environment: `HQ_SEED` (required, see below), `STAFF_TOKEN`, and `SMS_SECRET` if the SMS gateway is used. Render sets `PORT` itself.
4. For data that survives restarts and deploys, use a paid instance and add a disk mounted at `/data` (the image keeps SQLite at `/data/sosok.sqlite`).

On the free instance the server sleeps after 15 minutes without traffic (about a minute to wake: open the URL before presenting) and the database is lost on every restart and deploy. Each empty database starts a new data set, so phones drop their old copy and download again on their next sync; reports still queued on a phone from before the restart are dropped too. `HQ_SEED` is what keeps the HQ key the same across restarts: without it a new database makes a new key, and phones, which pin the first HQ key they see, would reject every later announcement.

**Docker** (any host; the image builds the PWA and serves it with the API):

```bash
docker build -t sosok .
docker run -p 8080:8080 -v sosok-data:/data -e STAFF_TOKEN=… sosok
```

The server looks up static files per request, so `pnpm --filter @sosok/web build` while it runs is picked up without a restart.
