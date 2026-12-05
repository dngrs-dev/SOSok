import {
  BatteryCharging,
  Droplet,
  Hospital,
  House,
  Pill,
  Utensils,
  Zap,
  type IconNode,
} from 'lucide';
import type { Map as MlMap } from 'maplibre-gl';
import type { ResourceType } from '@/api';

const NODES: Record<ResourceType, IconNode> = {
  water: Droplet,
  power: Zap,
  meds: Pill,
  shelter: House,
  hospital: Hospital,
  food: Utensils,
  charging: BatteryCharging,
};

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

function rasterize(type: ResourceType): Promise<ImageData> {
  const key = type;
  let p = loaded.get(key);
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
      img.onerror = () => reject(new Error(`Icon ${type} failed to load`));
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(toSvg(NODES[type]))}`;
    });
    loaded.set(key, p);
  }
  return p;
}

export const iconId = (type: ResourceType): string => `res-${type}`;

/** Adds a resource icon when the style asks for it (also after a theme switch). */
export async function resolveMissingImage(map: MlMap, id: string): Promise<void> {
  const type = id.startsWith('res-') ? (id.slice(4) as ResourceType) : null;
  if (!type || !(type in NODES)) {
    // Basemap POI icons missing from the sprite: draw nothing instead of warning.
    if (!map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
    return;
  }
  const data = await rasterize(type);
  if (!map.hasImage(id)) map.addImage(id, data, { pixelRatio: PIXEL_RATIO });
}

/** Adds every resource icon up front, so symbols never render without them. */
export async function addAllIcons(map: MlMap): Promise<void> {
  await Promise.all(
    (Object.keys(NODES) as ResourceType[]).map((t) => resolveMissingImage(map, iconId(t))),
  );
}
