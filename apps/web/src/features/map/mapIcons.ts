import {
  BatteryCharging,
  Building2,
  Construction,
  Droplet,
  DropletOff,
  Flame,
  HeartPulse,
  Hospital,
  House,
  LifeBuoy,
  MapPin,
  MessageSquare,
  Pill,
  Utensils,
  Waves,
  Zap,
  ZapOff,
  type IconNode,
} from 'lucide';
import type { Map as MlMap } from 'maplibre-gl';
import type { ReportCategory, ResourceType } from '@/api';

const NODES: Record<ResourceType, IconNode> = {
  water: Droplet,
  power: Zap,
  meds: Pill,
  shelter: House,
  hospital: Hospital,
  food: Utensils,
  charging: BatteryCharging,
};

/** Report categories, for the problems layer (`cat-<category>`). */
const CATEGORY_NODES: Record<ReportCategory, IconNode> = {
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

/** Icon node for a map image id: `res-<type>` or `cat-<category>`. */
function nodeFor(id: string): IconNode | undefined {
  if (id.startsWith('res-')) return NODES[id.slice(4) as ResourceType];
  if (id.startsWith('cat-')) return CATEGORY_NODES[id.slice(4) as ReportCategory];
  return undefined;
}

const SIZE = 48; // drawn at 2x for sharp icons
const PIXEL_RATIO = 2;

function toSvg(node: IconNode): string {
  const children = node
    .map(([tag, attrs]) => {
      const a = Object.entries(attrs)
        .map(([k, v]) => `${k}="${String(v)}"`)
        .join(' ');
      return `<${tag} ${a}/>`;
    })
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 24 24" ` +
    `fill="none" stroke="#000" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${children}</svg>`
  );
}

const loaded = new Map<string, Promise<ImageData>>();

function rasterize(id: string, node: IconNode): Promise<ImageData> {
  let p = loaded.get(id);
  if (!p) {
    p = new Promise<ImageData>((resolve, reject) => {
      const img = new Image(SIZE, SIZE);
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = SIZE;
        canvas.height = SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('No 2D context'));
        ctx.drawImage(img, 0, 0, SIZE, SIZE);
        resolve(ctx.getImageData(0, 0, SIZE, SIZE));
      };
      img.onerror = () => reject(new Error(`Icon ${id} failed to load`));
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(toSvg(node))}`;
    });
    loaded.set(id, p);
  }
  return p;
}

export const iconId = (type: ResourceType): string => `res-${type}`;
export const categoryIconId = (category: ReportCategory): string => `cat-${category}`;

/** Adds a resource or category icon when the style asks for it (also after a theme switch). */
export async function resolveMissingImage(map: MlMap, id: string): Promise<void> {
  const node = nodeFor(id);
  if (!node) {
    // Basemap POI icons missing from the sprite: draw nothing instead of warning.
    if (!map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
    return;
  }
  const data = await rasterize(id, node);
  if (!map.hasImage(id)) map.addImage(id, data, { pixelRatio: PIXEL_RATIO });
}

/** Adds every icon up front, so symbols never render without them. */
export async function addAllIcons(map: MlMap): Promise<void> {
  await Promise.all([
    ...(Object.keys(NODES) as ResourceType[]).map((t) => resolveMissingImage(map, iconId(t))),
    ...(Object.keys(CATEGORY_NODES) as ReportCategory[]).map((c) =>
      resolveMissingImage(map, categoryIconId(c)),
    ),
  ]);
}
