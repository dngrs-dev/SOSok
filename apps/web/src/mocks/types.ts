/**
 * Temporary copy of the shared contracts from PLAN.md §5.1.
 *
 * M2 owns the real types in `packages/shared/src/types.ts`. Until that package
 * exists, M1 works against this copy (PLAN.md §9: "use mocks with the same
 * types"). When `@sosok/shared` lands, replace this file with a re-export:
 *   export type * from '@sosok/shared';
 */

export type ResourceType =
  'water' | 'power' | 'meds' | 'shelter' | 'hospital' | 'food' | 'charging';
export type ResourceStatus = 'ok' | 'queue' | 'empty' | 'closed' | 'unknown';

export interface Resource {
  id: string; // osm:node/123 or ulid
  type: ResourceType;
  name: string;
  lat: number;
  lon: number;
  status: ResourceStatus;
  statusConfirmedAt: number; // ms; used for status confidence "ageing"
  confirmations: string[]; // deviceIds, G-set
  occupancy?: number; // PN-counter (people in a shelter)
  capacity?: number;
  source: 'osm' | 'user' | 'staff';
}

export type ReportCategory =
  | 'sos_medical'
  | 'sos_trapped'
  | 'fire'
  | 'flood'
  | 'blocked_road'
  | 'no_water'
  | 'no_power'
  | 'building_damage'
  | 'resource_status'
  | 'other';

export interface Report {
  id: string; // ulid
  deviceId: string;
  category: ReportCategory;
  severity: 1 | 2 | 3; // 3 = threat to life
  lat: number;
  lon: number;
  accuracyM?: number;
  createdHlc: string;
  text?: string; // ≤ 140 chars
  resourceId?: string;
  resourceStatus?: ResourceStatus;
  photoThumb?: string; // ≤ 10 KB, HTTP channel only
  channel: 'net' | 'qr' | 'sms' | 'sound';
  sig?: string; // device signature (Ed25519)
}

export type IncidentStatus = 'unverified' | 'probable' | 'confirmed' | 'false_alarm' | 'resolved';

export interface Incident {
  id: string;
  category: ReportCategory;
  reportIds: string[];
  lat: number;
  lon: number;
  credibility: number;
  status: IncidentStatus;
  priority: number;
  firstSeen: number;
  lastSeen: number;
}

export type TaskState = 'open' | 'taken' | 'done' | 'cancelled';

export interface Task {
  id: string;
  incidentId?: string;
  resourceId?: string;
  title: string;
  assigneeDeviceId?: string;
  state: TaskState;
  priority: number;
}
