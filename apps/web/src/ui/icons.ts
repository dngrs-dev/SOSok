import {
  Ban,
  BatteryCharging,
  Building2,
  CircleCheck,
  CircleHelp,
  CircleX,
  Construction,
  Droplet,
  DropletOff,
  Flame,
  HeartPulse,
  Hospital,
  House,
  LifeBuoy,
  MessageSquare,
  MapPin,
  Pill,
  Users,
  Utensils,
  Waves,
  Zap,
  ZapOff,
  type LucideIcon,
} from 'lucide-react';
import type { ReportCategory, ResourceStatus, ResourceType } from '@/api';

export const RESOURCE_ICONS: Record<ResourceType, LucideIcon> = {
  water: Droplet,
  power: Zap,
  meds: Pill,
  shelter: House,
  hospital: Hospital,
  food: Utensils,
  charging: BatteryCharging,
};

export const STATUS_ICONS: Record<ResourceStatus, LucideIcon> = {
  ok: CircleCheck,
  queue: Users,
  empty: CircleX,
  closed: Ban,
  unknown: CircleHelp,
};

export const CATEGORY_ICONS: Record<ReportCategory, LucideIcon> = {
  sos_medical: HeartPulse,
  sos_trapped: LifeBuoy,
  fire: Flame,
  flood: Waves,
  blocked_road: Construction,
  no_water: DropletOff,
  need_water: Droplet,
  need_meds: Pill,
  no_power: ZapOff,
  building_damage: Building2,
  resource_status: MapPin,
  other: MessageSquare,
};
