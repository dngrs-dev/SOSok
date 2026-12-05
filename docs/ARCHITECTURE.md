# SOSok architecture

```mermaid
flowchart LR
  Resident[Resident PWA] <--> Local[(IndexedDB: entities, op-log, outbox)]
  Local <-->|HTTP sync, SSE hints| Server[HQ server: Fastify]
  Local -->|Animated QR| Courier[Volunteer phone]
  Courier <-->|HTTP sync| Server
  Resident -->|SOS1 SMS| Gateway[Android SMS gateway]
  Gateway -->|Signed webhook over HTTPS| Server
  Server --> Store[(SQLite: append-only op-log)]
  Store --> Worker[Verification worker]
  Worker -->|HQ-signed incident ops| Store
  Store --> HQ[HQ dashboard /sztab]
  HQ -->|Signed broadcasts| Local
```

## Local-first data

Each phone keeps its whole state in IndexedDB ([apps/web/src/data/](../apps/web/src/data/)). Every change is an **operation**:

- `opId` (ULID), which makes delivery idempotent on every channel;
- a hybrid logical clock `hlc` (wall time, counter, device ID), which orders operations across devices;
- the author's device ID and an Ed25519 signature;
- a send priority (0 = SOS).

An operation is applied locally first and queued in the outbox. It leaves the phone over whichever channel appears first: HTTP, QR or SMS. Applying the same operations in any order, any number of times, gives the same state ([packages/shared/src/merge.ts](../packages/shared/src/merge.ts), covered by commutativity and idempotency tests).

| Data                 | Rule                                                              |
| -------------------- | ----------------------------------------------------------------- |
| Independent fields   | Last writer per field by HLC, ties broken by device ID            |
| Shelter occupancy    | PN-counter: per-device deltas are summed (+5 and +5 offline → 10) |
| Status confirmations | G-set: union of device IDs                                        |
| Task state           | Lattice open < taken < done; staff cancellation is terminal       |
| Reports              | Append-only, never edited                                         |
| Incident status      | A staff decision (`manualStatus`) overrides automatic scoring     |

Conflicts the merge resolved are listed on the phone at `/konflikty` (for example "status: empty ← ok", or "+5 and +5 → 10").

## HTTP sync

`POST /api/sync` takes at most 32 KB of operations per request, SOS first, gzip-compressed, and returns the server's operations after the phone's cursor, page by page. The server has an append-only SQLite op-log ([apps/server/](../apps/server/)). Once a device has sent its public key, the server rejects that device's operations if they are unsigned or forged. Phones open an SSE stream (`/api/events`) to hear about new data at once. Where a proxy buffers SSE (Cloudflare quick tunnels), they notice the missing `hello` event and poll every 5 s instead. Battery saver syncs in batches every 5 minutes.

## HQ identity and broadcasts

The server has its own Ed25519 key. It signs the incidents computed by the verification worker and the staff announcements. Phones pin the HQ key on first contact and drop broadcasts with an invalid signature, so a forged "evacuate now" never shows. The latest broadcast is shown as a banner labelled "Signed by HQ".

## Animated QR

The sender exports its **outbox**: operations HQ has not acknowledged yet, its own and those it carries for others. JSON is DEFLATE-compressed, base64url-encoded and shown as repeating frames. The receiver collects frames in any order, ignores repeated indices, checks the SHA-256 digest prefix, and imports through the same validation as HTTP sync. It then reports "Received N changes". Imported operations join the receiver's outbox, so a volunteer's phone carries them to HQ (courier mode). The receiver can answer with its own QR.

`SOSQ1:<24 hex digest characters>:<zero-based index>:<frame count>:<chunk>`

Each chunk is at most 480 characters. A transfer is limited to 256 frames and 512 KiB of uncompressed UTF-8 JSON. The digest checks transport integrity. Authenticity comes from the operation signatures. Code: [apps/web/src/channels/qr.ts](../apps/web/src/channels/qr.ts).

## SOS1 SMS

The SMS body is `SOS1:` followed by unpadded base64url. The 21-byte fixed layout uses big-endian integers ([packages/shared/src/codec.ts](../packages/shared/src/codec.ts)).

| Bytes     | Field                                                      |
| --------- | ---------------------------------------------------------- |
| 0         | Version 1                                                  |
| 1         | Category ordinal from the ordered list in the codec        |
| 2         | Severity 1–3                                               |
| 3–6       | Signed latitude × 100,000                                  |
| 7–10      | Signed longitude × 100,000                                 |
| 11–14     | Unsigned whole UTC minutes since 2026-01-01                |
| 15–18     | Unsigned FNV-1a hash of the UTF-8 device ID                |
| 19–20     | One reserved high bit, 12-bit resource index, 3-bit status |
| 21 onward | Up to 95 bytes of optional UTF-8 text                      |

The resource index and the status are zero when absent and one-based otherwise. The resource index points into the OSM resources of `poi.geojson`, which the phone and the server both ship in the same order. A report without text is 21 bytes, which the phone shows as "Your report weighs 21 bytes". Longer text is shortened to fit one 160-character SMS.

The gateway phone forwards the SMS to `POST /api/sms/inbound` with an HMAC-SHA256 signature. The server derives a ULID from the encoded minute and a hash of the message, so a webhook retry is the same operation. The report gets the pseudo device ID `sms-<hash>`. When the phone later syncs the original report, verification drops the SMS copy (same device hash, category, minute and position), so one witness is never counted twice.

SOS1 does not carry the report ID, the signature, seconds, a photo or the full device identity. The SMS is authenticated only up to the gateway.

## Verification

The worker ([apps/server/src/verification/](../apps/server/src/verification/), rules in [packages/shared/src/verification/](../packages/shared/src/verification/)) runs 300 ms after operations arrive and every 5 minutes for time decay.

1. **Clustering.** Reports of the same category within 150 m are grouped (400 m for floods), within 30 minutes (3 hours for infrastructure: water, power, roads, buildings, resources). For "other", the text must be similar. Incident IDs stay stable when a late report syncs.
2. **Credibility.** The score combines several signals:
   - independent devices: 1 → 35%, 2 → 60%, 3 → 80%, then diminishing;
   - author reputation (how often staff confirmed the device's reports);
   - distance of the author from the reported place, and a photo;
   - "outdated" or "false" votes, and anti-spam (more than 8 reports, or 3 SOS calls, in 10 minutes from one device);
   - time decay with a half-life per category.

   Below 30% an incident is _unverified_, up to 70% _probable_, above that _confirmed_. A volunteer who completed a task on site confirms the incident.

3. **Priority.** Severity × credibility × people at risk: the recorded occupancy of open shelters and hospitals within 600 m.

The dashboard shows the breakdown of every score. Without the server, the HQ laptop runs the same functions locally.

## Limitations and roadmap

- The sound channel ("Eter": a signed broadcast over ggwave) is not built. The broadcast is already signed, so any transport can carry it.
- SMS needs a gateway phone at HQ and cellular service at the sender.
- QR needs line of sight. Meshtastic/LoRa would carry the same operations over kilometres.
- A native Android wrapper would allow background sync and SMS without opening the app.
- Shelter data could come from PSP's "Gdzie się ukryć" service.
