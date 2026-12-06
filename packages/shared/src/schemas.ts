/**
 * Zod schemas mirroring `types.ts`. Used to validate everything that crosses
 * a trust boundary: HTTP requests, QR/SMS/sound payloads, IndexedDB imports.
 */
import { z } from 'zod';
import {
  BROADCAST_KINDS,
  CHANNELS,
  ENTITY_KINDS,
  INCIDENT_STATUSES,
  MERGE_KINDS,
  PHOTO_THUMB_MAX_BYTES,
  REPORT_CATEGORIES,
  REPORT_TEXT_MAX,
  RESOURCE_SOURCES,
  RESOURCE_STATUSES,
  RESOURCE_TYPES,
  TASK_STATES,
} from './types.js';
import { cleanVolunteerName, VOLUNTEER_NAME_MAX } from './volunteer.js';

/** Device id: URL-safe characters, e.g. a hex/base64url hash of a public key. */
export const deviceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{4,64}$/, 'invalid deviceId');

/** HLC string `wallMs(15 digits):counter(5 digits):deviceId`. */
export const hlcSchema = z.string().regex(/^\d{15}:\d{5}:[A-Za-z0-9_-]{4,64}$/, 'invalid hlc');

const idSchema = z.string().min(1).max(128);
const latSchema = z.number().min(-90).max(90);
const lonSchema = z.number().min(-180).max(180);

export const resourceTypeSchema = z.enum(RESOURCE_TYPES);
export const resourceStatusSchema = z.enum(RESOURCE_STATUSES);
export const reportCategorySchema = z.enum(REPORT_CATEGORIES);
export const incidentStatusSchema = z.enum(INCIDENT_STATUSES);
export const taskStateSchema = z.enum(TASK_STATES);
export const channelSchema = z.enum(CHANNELS);
export const severitySchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

export const resourceSchema = z.object({
  id: idSchema,
  type: resourceTypeSchema,
  name: z.string().max(200),
  lat: latSchema,
  lon: lonSchema,
  status: resourceStatusSchema,
  statusConfirmedAt: z.number().int().nonnegative(),
  confirmations: z.array(z.string()),
  occupancy: z.number().int().optional(),
  capacity: z.number().int().nonnegative().optional(),
  source: z.enum(RESOURCE_SOURCES),
});

export const reportSchema = z.object({
  id: idSchema,
  deviceId: deviceIdSchema,
  category: reportCategorySchema,
  severity: severitySchema,
  lat: latSchema,
  lon: lonSchema,
  accuracyM: z.number().nonnegative().optional(),
  authorLat: latSchema.optional(),
  authorLon: lonSchema.optional(),
  createdHlc: hlcSchema,
  text: z.string().max(REPORT_TEXT_MAX).optional(),
  resourceId: idSchema.optional(),
  resourceStatus: resourceStatusSchema.optional(),
  photoThumb: z.string().max(PHOTO_THUMB_MAX_BYTES).optional(),
  channel: channelSchema,
  sig: z.string().optional(),
});

export const incidentSchema = z.object({
  id: idSchema,
  category: reportCategorySchema,
  reportIds: z.array(idSchema),
  lat: latSchema,
  lon: lonSchema,
  credibility: z.number().min(0).max(1),
  status: incidentStatusSchema,
  manualStatus: incidentStatusSchema.optional(),
  votes: z.array(z.string().max(200)).optional(),
  priority: z.number(),
  firstSeen: z.number().int().nonnegative(),
  lastSeen: z.number().int().nonnegative(),
});

export const taskSchema = z.object({
  id: idSchema,
  incidentId: idSchema.optional(),
  resourceId: idSchema.optional(),
  title: z.string().min(1).max(200),
  assigneeDeviceId: deviceIdSchema.optional(),
  state: taskStateSchema,
  priority: z.number(),
});

export const broadcastSchema = z.object({
  id: idSchema,
  seq: z.number().int().nonnegative(),
  kind: z.enum(BROADCAST_KINDS),
  payload: z.unknown(),
  sig: z.string(),
});

export const opSchema = z.object({
  opId: idSchema,
  hlc: hlcSchema,
  deviceId: deviceIdSchema,
  entity: z.enum(ENTITY_KINDS),
  entityId: idSchema,
  field: z.string().min(1).max(64).optional(),
  kind: z.enum(MERGE_KINDS),
  value: z.unknown(),
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  sig: z.string().optional(),
});

export const volunteerPresenceSchema = z.object({
  hlc: hlcSchema,
  available: z.boolean(),
  lat: latSchema.optional(),
  lon: lonSchema.optional(),
  name: z
    .string()
    .min(1)
    .max(VOLUNTEER_NAME_MAX * 2) // UTF-16 units; the refine counts characters
    .refine((name) => cleanVolunteerName(name) === name, 'invalid volunteer name')
    .optional(),
  sig: z.string().length(88),
});

export const syncRequestSchema = z.object({
  deviceId: deviceIdSchema,
  cursor: z.number().int().nonnegative(),
  ops: z.array(opSchema),
  publicKey: z.string().optional(),
  lowData: z.boolean().optional(),
  volunteerPresence: volunteerPresenceSchema.optional(),
  dataset: z.string().min(1).max(64).optional(),
});

export const syncResponseSchema = z.object({
  cursor: z.number().int().nonnegative(),
  ops: z.array(opSchema),
  more: z.boolean(),
  accepted: z.array(z.string()),
  rejected: z.array(z.object({ opId: z.string(), reason: z.string() })),
  volunteerPresenceHlc: hlcSchema.optional(),
  dataset: z.string().min(1).max(64).optional(),
});

export const smsInboundSchema = z.object({
  from: z.string().min(1),
  message: z.string().min(1),
});

export const broadcastRequestSchema = z.object({
  kind: z.enum(BROADCAST_KINDS),
  payload: z.unknown(),
});
