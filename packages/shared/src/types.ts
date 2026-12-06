/**
 * Shared contracts for SOSok (PLAN.md §5).
 *
 * Owner: M2. Other modules propose changes to M2; do not edit directly.
 * Breaking changes need a `!` in the commit and a `BREAKING CHANGE:` footer.
 */

// ---------------------------------------------------------------------------
// 5.1 Entities
// ---------------------------------------------------------------------------

export const RESOURCE_TYPES = [
  'water',
  'power',
  'meds',
  'shelter',
  'hospital',
  'food',
  'charging',
] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const RESOURCE_STATUSES = ['ok', 'queue', 'empty', 'closed', 'unknown'] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

export const RESOURCE_SOURCES = ['osm', 'user', 'staff'] as const;
export type ResourceSource = (typeof RESOURCE_SOURCES)[number];

export interface Resource {
  /** `osm:node/123` or a ULID. */
  id: string;
  type: ResourceType;
  name: string;
  lat: number;
  lon: number;
  status: ResourceStatus;
  /** Epoch ms of the last status confirmation; used for status "ageing". */
  statusConfirmedAt: number;
  /** Device ids that confirmed the current status (G-set). */
  confirmations: string[];
  /** People in a shelter (PN-counter). */
  occupancy?: number;
  capacity?: number;
  source: ResourceSource;
}

export const REPORT_CATEGORIES = [
  'sos_medical',
  'sos_trapped',
  'fire',
  'flood',
  'blocked_road',
  'no_water',
  'need_water',
  'need_meds',
  'no_power',
  'building_damage',
  'resource_status',
  'other',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export type Severity = 1 | 2 | 3;

export const CHANNELS = ['net', 'qr', 'sms', 'sound'] as const;
export type Channel = (typeof CHANNELS)[number];

/** Max length of `Report.text`. */
export const REPORT_TEXT_MAX = 140;
/** Max size of `Report.photoThumb` (data URL / base64), in bytes. */
export const PHOTO_THUMB_MAX_BYTES = 10 * 1024;

/** Immutable (append-only): reports are never edited, only followed by new ones. */
export interface Report {
  /** ULID. */
  id: string;
  deviceId: string;
  category: ReportCategory;
  /** 3 = threat to life. */
  severity: Severity;
  lat: number;
  lon: number;
  accuracyM?: number;
  /**
   * Where the author stood, only when they marked the event elsewhere on the
   * map (rounded to ~10 m). Far from the event → less trust (PLAN.md F6).
   */
  authorLat?: number;
  authorLon?: number;
  createdHlc: string;
  /** ≤ 140 chars. */
  text?: string;
  resourceId?: string;
  resourceStatus?: ResourceStatus;
  /** ≤ 10 KB, HTTP channel only. */
  photoThumb?: string;
  channel: Channel;
  /** Device signature (Ed25519), base64. */
  sig?: string;
}

export const INCIDENT_STATUSES = [
  'unverified',
  'probable',
  'confirmed',
  'false_alarm',
  'resolved',
] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export interface Incident {
  id: string;
  category: ReportCategory;
  reportIds: string[];
  /** Centroid. */
  lat: number;
  lon: number;
  /** 0..1 */
  credibility: number;
  /**
   * Effective status: `manualStatus` when staff decided, otherwise the
   * automatic status from scoring.
   */
  status: IncidentStatus;
  /** Manual staff decision; overrides automatic scoring (PLAN.md §5.2). */
  manualStatus?: IncidentStatus;
  /**
   * "Outdated" / "false alarm" votes from people on site, as a G-set of
   * `<deviceId>:<outdated|false_alarm>` (PLAN.md F6).
   */
  votes?: string[];
  /** Sort order for HQ (higher = more urgent). */
  priority: number;
  firstSeen: number;
  lastSeen: number;
}

export const TASK_STATES = ['open', 'taken', 'done', 'cancelled'] as const;
export type TaskState = (typeof TASK_STATES)[number];

export interface Task {
  id: string;
  incidentId?: string;
  resourceId?: string;
  title: string;
  assigneeDeviceId?: string;
  /** Monotonic lattice: open < taken < done; cancelled is terminal. */
  state: TaskState;
  priority: number;
}

export const BROADCAST_KINDS = ['alert', 'resource_update', 'info'] as const;
export type BroadcastKind = (typeof BROADCAST_KINDS)[number];

/** Staff announcement (alert, "water is back"). */
export interface Broadcast {
  id: string;
  seq: number;
  kind: BroadcastKind;
  payload: unknown;
  /** Signed with the HQ key. */
  sig: string;
}

// ---------------------------------------------------------------------------
// 5.2 Operations and merging
// ---------------------------------------------------------------------------

export const MERGE_KINDS = ['lww', 'counter', 'gset', 'state', 'append'] as const;
/**
 * - `lww`: per-field last-writer-wins by HLC (tie → higher deviceId).
 *   Without `field`, `value` is a partial entity and every key is LWW-set.
 * - `counter`: PN-counter; `value` is a numeric delta (+/-).
 * - `gset`: grow-only set; `value` is a string or string[] to add.
 * - `state`: task state lattice; `value` is a `TaskState`.
 * - `append`: immutable entity (reports); `value` is the whole entity.
 */
export type MergeKind = (typeof MERGE_KINDS)[number];

export const ENTITY_KINDS = ['resource', 'report', 'task', 'incident'] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

/** 0 = SOS (sent first), 3 = photos/minor. */
export type OpPriority = 0 | 1 | 2 | 3;

export interface Op {
  /** ULID, unique; replays are ignored. */
  opId: string;
  /** Hybrid Logical Clock `wallMs:counter:deviceId` (see hlc.ts). */
  hlc: string;
  deviceId: string;
  entity: EntityKind;
  entityId: string;
  field?: string;
  kind: MergeKind;
  value: unknown;
  priority: OpPriority;
  /** Optional Ed25519 signature of the op by its device, base64. */
  sig?: string;
}

/** Maps entity kinds to their materialised types. */
export interface EntityMap {
  resource: Resource;
  report: Report;
  task: Task;
  incident: Incident;
}

// ---------------------------------------------------------------------------
// 5.3 Server API
// ---------------------------------------------------------------------------

/** Max size of the serialised `ops` array in one sync request, in bytes. */
export const SYNC_MAX_BATCH_BYTES = 32 * 1024;
/** Default number of ops the server returns per page. */
export const SYNC_PAGE_SIZE = 500;

/** A signed opt-in to the HQ assignment roster, independent of report ops. */
export interface VolunteerPresence {
  hlc: string;
  available: boolean;
  /** Approximate position (3 decimals, ~100 m) so HQ can send the nearest volunteer. */
  lat?: number;
  lon?: number;
  /** Name or nickname HQ shows (≤ 40 chars, see `cleanVolunteerName`). */
  name?: string;
  sig: string;
}

/** One available volunteer as HQ sees it (`GET /api/volunteers`). */
export interface VolunteerEntry {
  deviceId: string;
  name?: string;
  /** Approximate position (~100 m), when the phone shared one. */
  lat?: number;
  lon?: number;
  /** Epoch ms of the volunteer's last presence update. */
  at: number;
}

/** `GET /api/volunteers` response (staff only). */
export interface VolunteersResponse {
  volunteers: VolunteerEntry[];
}

/** `POST /api/sync` request. */
export interface SyncRequest {
  deviceId: string;
  /** Server cursor the client has seen so far (0 = nothing). */
  cursor: number;
  /** Ops sorted by priority; serialised size ≤ 32 KB. */
  ops: Op[];
  /** Device public key (base64), sent so the server can verify signatures. */
  publicKey?: string;
  /** "Low data" mode: the server leaves other people's photos out (PLAN.md F9). */
  lowData?: boolean;
  volunteerPresence?: VolunteerPresence;
  /** Data set this device holds (`SyncResponse.dataset`), when it knows one. */
  dataset?: string;
}

/** `POST /api/sync` response. */
export interface SyncResponse {
  /** New cursor to send next time. */
  cursor: number;
  /** Ops the client does not have yet (deltas since `cursor`). */
  ops: Op[];
  /** More pages available; call again with the new cursor. */
  more: boolean;
  /** opIds from the request the server accepted (stored or already known). */
  accepted: string[];
  /** opIds the server rejected, with a reason. */
  rejected: { opId: string; reason: string }[];
  volunteerPresenceHlc?: string;
  /**
   * Id of the server's data set. It changes only when the demo data is reset;
   * a phone that sees a new id drops its local copy and syncs from scratch.
   */
  dataset?: string;
}

/** `POST /api/sms/inbound` body from SMS Gateway for Android. */
export interface SmsInbound {
  from: string;
  message: string;
}

/** `GET /api/broadcasts?since=seq` response. */
export interface BroadcastsResponse {
  broadcasts: Broadcast[];
}

/** `POST /api/broadcast` request (staff). */
export interface BroadcastRequest {
  kind: BroadcastKind;
  payload: unknown;
}

/** `GET /api/health` response. */
export interface HealthResponse {
  ok: true;
  /** Server time in epoch ms (clients can use it for HLC skew checks). */
  time: number;
  version: string;
}

// ---------------------------------------------------------------------------
// Peer exchange (QR / sound channels, M4)
// ---------------------------------------------------------------------------

/**
 * What a peer already has: for every deviceId, the highest HLC seen from it.
 * Used by `exportOpsSince` to send only the ops the peer lacks.
 */
export type PeerVector = Record<string, string>;

/** Result of importing ops from any channel. */
export interface ImportResult {
  /** Ops stored for the first time. */
  added: number;
  /** Ops already known (idempotent replays). */
  duplicates: number;
  /** Ops that failed validation or signature checks. */
  rejected: number;
}

// ---------------------------------------------------------------------------
// Contracts implemented by other modules (signatures only)
// ---------------------------------------------------------------------------

/**
 * M4, `codec.ts`: report → `SOS1:` base64url string (≤ 160 chars for SMS).
 * `resources` is the shared list of resource ids, so a resource travels as a
 * 12-bit index instead of its full id.
 */
export type EncodeCompact = (
  report: Pick<Report, 'deviceId' | 'category' | 'severity' | 'lat' | 'lon' | 'createdHlc'> &
    Partial<Pick<Report, 'text' | 'resourceId' | 'resourceStatus'>>,
  resources?: readonly string[],
) => string;
/**
 * M4, `codec.ts`: `SOS1:` string → report without an id; the receiver assigns
 * a stable id (the server derives it from the sender and the message).
 */
export type DecodeCompact = (compact: string, resources?: readonly string[]) => Omit<Report, 'id'>;

/** M3, `verification/`: group reports into incidents. */
export type ClusterReports = (reports: Report[], now: number) => Incident[];
