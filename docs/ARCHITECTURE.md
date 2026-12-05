# SOSok architecture

```mermaid
flowchart LR
  Resident[Resident PWA] <--> Local[(IndexedDB and operation log)]
  Local <-->|HTTP deltas| Server[HQ sync API]
  Local -->|Animated QR| Receiver[Volunteer or HQ PWA]
  Receiver <-->|HTTP deltas| Server
  Resident -->|SOS1 SMS| Gateway[Gateway Android phone]
  Gateway -->|Signed webhook over HTTPS| Server
  Server --> Store[(SQLite operation log)]
  Store --> Verification[Incident clustering and scoring]
  Verification --> HQ[HQ dashboard]
```

The PWA reads and writes local state. Operations carry unique IDs and hybrid logical clock timestamps. The sync engine and HQ storage are responsible for persistence and idempotent application across all transports. QR carries original operations, so it preserves IDs and metadata across transfers.

| Data | Rule |
|---|---|
| Independent fields | Last writer per field by HLC, then device ID |
| Shelter occupancy | Sum per-device deltas |
| Confirmations | Union of device IDs |
| Task state | Monotonic progression from open to taken to done, with terminal staff cancellation |
| Reports | Append-only |
| Confirmed and false alarm decisions | Staff decision overrides automated scoring |

## Animated QR

The sender exports operations through the M2 channel API. JSON is DEFLATE-compressed, base64url-encoded and presented as repeating frames. A receiver collects frames in arbitrary order, ignores repeated indices, checks the SHA-256 digest prefix and runs each operation through the M2 parser before calling the importer. The receipt shows the number newly imported. The receiver can then show its available operations as a QR reply.

`SOSQ1:<24 hex digest characters>:<zero-based index>:<frame count>:<chunk>`

Each chunk is at most 480 characters. A transfer is limited to 256 frames and 512 KiB of uncompressed UTF-8 JSON. The digest checks transport integrity. Operation authenticity remains the responsibility of the core importer and shared signing protocol.

## SOS1 SMS

The SMS body is `SOS1:` followed by unpadded base64url. The 21-byte fixed layout uses big-endian integers.

| Bytes | Field |
|---|---|
| 0 | Version 1 |
| 1 | Category ordinal from the ordered list in the codec |
| 2 | Severity 1–3 |
| 3–6 | Signed latitude × 100,000 |
| 7–10 | Signed longitude × 100,000 |
| 11–14 | Unsigned whole UTC minutes since 2026-01-01 |
| 15–18 | Unsigned FNV-1a hash of the UTF-8 device ID |
| 19–20 | One reserved high bit, 12-bit resource index, 3-bit status ordinal |
| 21 onward | Up to 95 bytes of optional UTF-8 text |

The resource index and status use zero for absent and one-based values otherwise. Dictionary order must match across sender and HQ. An empty report body costs 21 binary bytes and 33 SMS characters including the prefix. A full body fits 160 SMS characters. The composer exposes the binary size and leaves transmission to the phone's messaging app.

The webhook authenticates the gateway using the raw request body and timestamp, decodes SOS1, and allocates a deterministic ULID from the encoded minute and a hash of the message. Retries produce the same operation ID, so the M2 importer can deduplicate them. The SOS1 wire format omits the original report ID, signature, second-level precision, photo and full device identity. Two identical SOS1 payloads merge as one. A report that also arrives through HTTP or QR may have a separate ID and can still be clustered with its SMS copy. SMS authentication covers the gateway delivery. The report itself carries only a short device hash.

## Verification and roadmap

M3 groups reports by category, distance and time. Independent reports improve credibility with diminishing returns. Reputation, distance, photos, votes and age affect the score. Staff and volunteer confirmation can override it. The HQ dashboard presents incidents and assigns tasks through the same operation log.

The planned deployment uses an HTTPS PWA and an HQ server on a laptop or Raspberry Pi. An Android handset bridges the cellular SMS channel. The roadmap includes signed audio broadcasts over ggwave, Meshtastic/LoRa transport, a native Android wrapper, and shelter data from PSP's Gdzie się ukryć service.
