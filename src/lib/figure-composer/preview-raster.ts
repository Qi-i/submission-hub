/** Interactive preview only. Publication export still uses the original
 * project geometry and independently requested physical size/DPI. */
export const PREVIEW_PIXEL_LIMIT = 16_000_000
export const PREVIEW_EDGE_LIMIT = 8192

export function planPreviewRaster(width: number, height: number, zoom: number, devicePixelRatio: number) {
  const w = Number.isFinite(width) ? Math.max(1, width) : 1
  const h = Number.isFinite(height) ? Math.max(1, height) : 1
  const z = Number.isFinite(zoom) ? Math.max(.02, Math.min(4, zoom)) : 1
  const dpr = Number.isFinite(devicePixelRatio) ? Math.max(1, Math.min(2, devicePixelRatio)) : 1
  const scale = Math.min(z * dpr, PREVIEW_EDGE_LIMIT / w, PREVIEW_EDGE_LIMIT / h, Math.sqrt(PREVIEW_PIXEL_LIMIT / w / h))
  const rasterWidth = Math.max(1, Math.floor(w * scale))
  const rasterHeight = Math.max(1, Math.floor(h * scale))
  return { width: rasterWidth, height: rasterHeight, scaleX: rasterWidth / w, scaleY: rasterHeight / h }
}
