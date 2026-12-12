/** Place a canonical longitude in the visible world without changing saved coordinates. */
export function visibleLongitude(longitude, centre = 0) {
  return longitude + 360 * Math.round((centre - longitude) / 360)
}

/** Find the smallest longitude arc containing the locations, including date-line crossings. */
export function locationBounds(points = [], centre = 0) {
  const valid = points.filter(point => Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90
    && Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180)
  if (!valid.length) return null
  const longitudes = [...new Set(valid.map(point => (point.longitude + 360) % 360))].sort((a, b) => a - b)
  let start = 0; let gap = -1
  for (let index = 0; index < longitudes.length; index++) {
    const next = index + 1 < longitudes.length ? longitudes[index + 1] : longitudes[0] + 360
    if (next - longitudes[index] > gap) { gap = next - longitudes[index]; start = (index + 1) % longitudes.length }
  }
  const west = longitudes[start]; const east = west + 360 - gap
  const offset = 360 * Math.round((centre - (west + east) / 2) / 360)
  let south = 90; let north = -90
  for (const point of valid) { south = Math.min(south, point.latitude); north = Math.max(north, point.latitude) }
  return [[south, west + offset], [north, east + offset]]
}

/** Keep one world and its neighbours available for offline panning near the date line. */
export function worldOffsets(centre = 0) {
  const offset = 360 * Math.round(centre / 360)
  return [offset - 360, offset, offset + 360]
}

/** Map selection preserves entered metadata and never invents location accuracy. */
export function selectedMapLocation(data, latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90) return null
  const wrapped = ((longitude + 180) % 360 + 360) % 360 - 180
  return { ...data, latitude: Number(latitude.toFixed(6)), longitude: Number(wrapped.toFixed(6)), precision: 'unknown' }
}

/** Move a measured Leaflet tooltip inside the visible part of its own map. */
export function tooltipOffset(bounds, tooltip, inset = 8) {
  const fit = (start, end, low, high) => Math.max(low + inset - start, Math.min(0, high - inset - end))
  return {
    x: fit(tooltip.left, tooltip.right, bounds.left, bounds.right),
    y: fit(tooltip.top, tooltip.bottom, bounds.top, bounds.bottom),
  }
}

/** Leaflet normally focuses its map on mousedown. Prevent a scrolling dialog or
 * workspace from moving the marker between pointer-down and pointer-up. */
export function focusMapWithoutScrolling(event) {
  if (!event.target.closest('.leaflet-control')) event.currentTarget.focus({ preventScroll: true })
}
