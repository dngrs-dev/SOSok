# SOSok

SOSok is an offline-first prototype for neighbourhood mutual aid and crisis response headquarters. It is designed for the BEST Hacking League track **Cyfrowa Tarcza: Systemy Odporne na Kryzys**.

Residents can find essential resources and report local problems when mobile data is unavailable. The project uses an offline map and a local send queue. Volunteers can carry queued changes between phones using animated QR codes, and residents with cellular service can send a compact report to HQ by SMS. Polish is the default UI language, with English available.

[Development plan](PLAN.md) · [Architecture](docs/ARCHITECTURE.md) · [Demo and recording script](docs/DEMO.md)

## Run and integrate the channels

The M4 branch contains the codec, QR and SMS controls, SMS inbound plugin, and tests. The monorepo scaffold, resident screen, sync store, and HQ entry point come from M1–M3. After merging those modules, run `pnpm install` and use the development commands declared by the web and server workspaces.

- Add `qrcode` and `qr-scanner` to the web workspace and `@types/qrcode` to its development dependencies. Keep the QR scanner worker in the offline build and service worker cache.
- Mount `mountChannels` from `apps/web/src/channels/view.ts` on the offline report and volunteer handover screens. Pass the i18n translator, M2 operation parser, exporter, and an importer that returns the number of newly accepted operations. An empty peer vector requests the complete list available for handover. Call the returned cleanup function when the screen closes.
- Register `registerSmsInbound` as a Fastify plugin, using `app.register(registerSmsInbound, { secret, resources, importOps })`. Route the operation through the same persistence and verification pipeline as ordinary sync. Supply an identical ordered resource dictionary to the SMS composer and the server if sending resource statuses.
- Enable the SMS setup below and serve the PWA over HTTPS so the receiving phone can open its camera. Load the app on both phones before going offline.

### Run M4 tests before the workspace merge

With Node.js 24 and npm, copy `apps` and `packages` to an empty temporary directory and run these commands from that directory.

```sh
npm install --no-save vitest typescript fastify qrcode qr-scanner @types/node @types/qrcode
npx vitest run
npx tsc --noEmit --strict --skipLibCheck --target es2022 --module nodenext --allowImportingTsExtensions --types node apps/web/src/channels/view.ts apps/server/src/sms/inbound.ts
```

### Connect the SMS gateway

1. Install SMS Gateway for Android on a spare phone with an active SIM. Grant the incoming SMS permission.
2. Copy the signing key from **Settings → Webhooks → Signing Key** into the HQ server's secret configuration. Keep it out of the web bundle.
3. Register a single-message `sms:received` webhook pointing to `https://<hq-domain>/api/sms/inbound`. The app passes the raw JSON and signature headers to HQ. Use the gateway SIM number in international format as the SMS destination.
4. Send a fixture report with Wi-Fi and mobile data disabled on the resident phone and cellular service enabled. Keep the gateway phone online so it can forward the SMS to HQ. Confirm that the report appears once after replaying the webhook.

[Official SMS Gateway webhook setup](https://docs.sms-gate.app/features/webhooks/)

## Technologies

| Technology | Role |
|---|---|
| TypeScript and Node.js | Shared codec and HQ endpoint |
| Fastify and Node.js Crypto | Signed SMS webhook and deterministic replay identity |
| qrcode and qr-scanner | Animated QR rendering and camera scanning |
| Compression Streams and Web Crypto | Deflate and checksum for QR packets |
| SMS Gateway for Android | Forwards incoming SMS to HQ |
| Vitest | Codec, QR transport and inbound webhook tests |

See the [planned stack](PLAN.md#3-tech-stack) for the other modules.

## Screenshots and demo

Capture the Polish offline report screen, QR progress and receipt, SMS size, and HQ incident view from the integrated build. The [demo script](docs/DEMO.md) gives the exact capture sequence and device setup.

## Contributing

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) with the [project scopes](PLAN.md#91-commits-conventional-commits-mandatory).
