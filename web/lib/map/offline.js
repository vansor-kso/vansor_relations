import L from 'leaflet'
import land from '../../assets/land.json'
import { worldOffsets } from './geometry.js'

/** Draw local geography in the visible world and retain it across date-line panning. */
export function offlineGeography(map, { grid = false } = {}) {
  const background = L.layerGroup().addTo(map)
  let centreOffset = null
  function refresh() {
    const offsets = worldOffsets(map.getCenter().lng)
    if (centreOffset === offsets[1]) return
    centreOffset = offsets[1]; background.clearLayers()
    for (const offset of offsets) {
      L.geoJSON(land, { interactive: false, pane: 'tilePane',
        coordsToLatLng: coordinates => L.latLng(coordinates[1], coordinates[0] + offset),
        style: { color: '#bdc8cf', weight: 0.7, fillColor: '#dce4e8', fillOpacity: 1 } }).addTo(background)
      if (!grid) continue
      const style = { interactive: false, pane: 'tilePane', color: '#bfd2d7', weight: 0.5, opacity: 0.4 }
      for (let longitude = -180; longitude <= 180; longitude += 30) L.polyline([[-80, longitude + offset], [80, longitude + offset]], style).addTo(background)
      for (let latitude = -60; latitude <= 60; latitude += 30) L.polyline([[latitude, offset - 180], [latitude, offset + 180]], style).addTo(background)
    }
  }
  map.on('moveend', refresh); refresh()
  return () => { map.off('moveend', refresh); background.remove() }
}
