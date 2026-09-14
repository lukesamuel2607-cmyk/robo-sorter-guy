import { AREA, BASKET_MASK, ITEMS } from './physics.mjs';

export const SCAN_SIZE = 240;

export function measure(pixels, size = SCAN_SIZE) {
  const blobs = Array.from({ length: 5 }, () => ({ count: 0, x: 0, y: 0, left: size, right: 0, top: size, bottom: 0 }));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (x + y * size) * 4;
      const label = +(pixels[i] > 127) + 2 * (pixels[i + 1] > 127) + 4 * (pixels[i + 2] > 127);
      const blob = blobs[label];
      if (!label || !blob) continue;
      blob.count++;
      blob.x += x;
      blob.y += y;
      blob.left = Math.min(blob.left, x);
      blob.right = Math.max(blob.right, x);
      blob.top = Math.min(blob.top, y);
      blob.bottom = Math.max(blob.bottom, y);
    }
  }
  const backProject = (x, y) => [AREA.left + (x + .5) / size * (AREA.right - AREA.left),
    AREA.bottom + (y + .5) / size * (AREA.top - AREA.bottom)];
  const items = new Map();
  for (const item of ITEMS) {
    const blob = blobs[item.mask];
    if (blob.count > 36) items.set(item.id, backProject(blob.x / blob.count, blob.y / blob.count));
  }
  const marker = blobs[BASKET_MASK];
  const basket = marker.count > 80 && marker.right - marker.left >= 46 && marker.bottom - marker.top >= 40
    ? backProject((marker.left + marker.right) / 2, (marker.top + marker.bottom) / 2) : null;
  return { items, basket };
}
