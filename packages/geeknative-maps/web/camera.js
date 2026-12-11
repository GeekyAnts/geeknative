/** Shared camera math for the web map. Zoom is Web Mercator, from 1 to 18. */

export const TILE_SIZE = 256
export const MIN_ZOOM = 1
export const MAX_ZOOM = 18
export const MAX_LATITUDE = 85.0511287798066
const HIT_RADIUS = 18

/**
 * @param {{ latitude?: number, longitude?: number, zoom?: number }} camera
 */
export function clampCamera(camera) {
  const zoom = clamp(Number(camera?.zoom) || MIN_ZOOM, MIN_ZOOM, MAX_ZOOM)
  const latitude = clamp(Number(camera?.latitude) || 0, -MAX_LATITUDE, MAX_LATITUDE)
  const longitude = wrapLongitude(Number(camera?.longitude) || 0)
  return { latitude, longitude, zoom }
}

/**
 * World pixels at `zoom`. `zoom` may be fractional.
 * @param {number} latitude
 * @param {number} longitude
 * @param {number} zoom
 */
export function project(latitude, longitude, zoom) {
  const scale = TILE_SIZE * 2 ** zoom
  const x = ((longitude + 180) / 360) * scale
  const sin = Math.sin((latitude * Math.PI) / 180)
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale
  return { x, y }
}

/**
 * @param {number} x
 * @param {number} y
 * @param {number} zoom
 */
export function unproject(x, y, zoom) {
  const scale = TILE_SIZE * 2 ** zoom
  const longitude = (x / scale) * 360 - 180
  const n = Math.PI - (2 * Math.PI * y) / scale
  const latitude = (180 / Math.PI) * Math.atan(Math.sinh(n))
  return clampCamera({ latitude, longitude, zoom })
}

/**
 * @param {number} zoom
 * @param {number} x
 * @param {number} y
 */
export function tileUrl(zoom, x, y) {
  return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`
}

/**
 * @param {{ latitude: number, longitude: number, zoom: number }} camera
 * @param {number} dx
 * @param {number} dy
 */
export function panByPixels(camera, dx, dy) {
  const cam = clampCamera(camera)
  const z = Math.floor(cam.zoom)
  const scale = 2 ** (cam.zoom - z)
  const center = project(cam.latitude, cam.longitude, z)
  const next = unproject(center.x - dx / scale, center.y - dy / scale, z)
  return clampCamera({ latitude: next.latitude, longitude: next.longitude, zoom: cam.zoom })
}

/**
 * @param {{ latitude: number, longitude: number, zoom: number }} camera
 * @param {number} delta
 */
export function zoomBy(camera, delta) {
  const cam = clampCamera(camera)
  return clampCamera({ ...cam, zoom: cam.zoom + delta })
}

/**
 * @param {{ latitude: number, longitude: number, zoom: number }} camera
 * @param {number} width
 * @param {number} height
 */
export function tileLayout(camera, width, height) {
  const cam = clampCamera(camera)
  if (width <= 0 || height <= 0) return { camera: cam, originX: 0, originY: 0, tiles: [] }
  const z = Math.floor(cam.zoom)
  const scale = 2 ** (cam.zoom - z)
  const tilePx = TILE_SIZE * scale
  const center = project(cam.latitude, cam.longitude, z)
  const originX = center.x * scale - width / 2
  const originY = center.y * scale - height / 2
  const n = 2 ** z
  const x0 = Math.floor(originX / tilePx)
  const y0 = Math.floor(originY / tilePx)
  const x1 = Math.floor((originX + width) / tilePx)
  const y1 = Math.floor((originY + height) / tilePx)
  /** @type {{ key: string, url: string, left: number, top: number, size: number }[]} */
  const tiles = []
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      if (y < 0 || y >= n) continue
      const wrapped = ((x % n) + n) % n
      tiles.push({
        key: `${z}/${x}/${y}`,
        url: tileUrl(z, wrapped, y),
        left: x * tilePx - originX,
        top: y * tilePx - originY,
        size: tilePx,
      })
    }
  }
  return { camera: cam, originX, originY, tiles }
}

/**
 * @param {{ latitude: number, longitude: number, zoom: number }} camera
 * @param {number} width
 * @param {number} height
 * @param {{ latitude: number, longitude: number }} marker
 */
export function markerOffset(camera, width, height, marker) {
  const cam = clampCamera(camera)
  const z = Math.floor(cam.zoom)
  const scale = 2 ** (cam.zoom - z)
  const center = project(cam.latitude, cam.longitude, z)
  const originX = center.x * scale - width / 2
  const originY = center.y * scale - height / 2
  const point = project(marker.latitude, marker.longitude, z)
  return { x: point.x * scale - originX, y: point.y * scale - originY }
}

/**
 * A marker under the point wins. Otherwise the point is a map tap.
 * @param {{
 *   camera: { latitude: number, longitude: number, zoom: number },
 *   width: number,
 *   height: number,
 *   markers: { id: string, latitude: number, longitude: number, title?: string }[],
 *   x: number,
 *   y: number,
 * }} input
 * @returns {{ type: 'marker', marker: { id: string, latitude: number, longitude: number, title?: string } } | { type: 'map', latitude: number, longitude: number }}
 */
export function clickTarget(input) {
  const cam = clampCamera(input.camera)
  for (let i = input.markers.length - 1; i >= 0; i--) {
    const marker = input.markers[i]
    const point = markerOffset(cam, input.width, input.height, marker)
    const dx = point.x - input.x
    const dy = point.y - input.y
    if (dx * dx + dy * dy <= HIT_RADIUS * HIT_RADIUS) return { type: 'marker', marker }
  }
  const z = Math.floor(cam.zoom)
  const scale = 2 ** (cam.zoom - z)
  const center = project(cam.latitude, cam.longitude, z)
  const originX = center.x * scale - input.width / 2
  const originY = center.y * scale - input.height / 2
  const coord = unproject((originX + input.x) / scale, (originY + input.y) / scale, z)
  return { type: 'map', latitude: coord.latitude, longitude: coord.longitude }
}

/** @param {number} value @param {number} min @param {number} max */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/** @param {number} longitude */
function wrapLongitude(longitude) {
  if (!Number.isFinite(longitude)) return 0
  return (((longitude + 180) % 360) + 360) % 360 - 180
}
