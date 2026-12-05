/** Photo thumbnails must stay under 10 KB (PLAN.md §5.1, HTTP channel only). */
export const MAX_THUMB_CHARS = 10_000;

/** Scales (w, h) to fit inside a `max` x `max` box, never upscaling. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/**
 * Compresses a camera photo to a JPEG data URL of at most MAX_THUMB_CHARS,
 * lowering quality first and then resolution.
 */
export async function makeThumbnail(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D context');
    for (const side of [320, 240, 180, 120]) {
      const { w, h } = fitWithin(bitmap.width, bitmap.height, side);
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(bitmap, 0, 0, w, h);
      for (const q of [0.6, 0.45, 0.3]) {
        const url = canvas.toDataURL('image/jpeg', q);
        if (url.length <= MAX_THUMB_CHARS) return url;
      }
    }
    throw new Error('Photo too large');
  } finally {
    bitmap.close();
  }
}
