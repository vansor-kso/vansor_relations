<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import NcButton from '@nextcloud/vue/components/NcButton'
import { focusMapWithoutScrolling, selectedMapLocation, visibleLongitude } from '../../lib/map/geometry.js'
import { offlineGeography } from '../../lib/map/offline.js'

const props = defineProps({ modelValue: Object, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const surface = ref(null)
let map, marker, observer, removeGeography
/** The picker never sends locations or searches to an external provider. */
function refreshMarker() {
  if (!map) return
  const { latitude, longitude } = props.modelValue || {}
  marker?.remove(); marker = null
  if (Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
    marker = L.circleMarker([latitude, visibleLongitude(longitude, map.getCenter().lng)], { radius: 8, color: '#075985', fillColor: '#0ea5e9', fillOpacity: 0.9 }).addTo(map)
  }
}
function pick(event) {
  if (props.disabled) return
  const selected = selectedMapLocation(props.modelValue, event.latlng.lat, event.latlng.lng)
  if (selected) emit('update:modelValue', selected)
}
function clear() { if (!props.disabled) emit('update:modelValue', { ...props.modelValue, latitude: null, longitude: null, precision: 'unknown' }) }
/** Wait for the collapsed picker to have dimensions before choosing its initial centre. */
function initialize() {
  map = L.map(surface.value, { worldCopyJump: true, trackResize: false, minZoom: 1, maxZoom: 12, attributionControl: false })
  map.setView([35, 0], 2)
  removeGeography = offlineGeography(map)
  L.control.attribution({ prefix: false }).addAttribution('Geography: <a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noopener noreferrer">Natural Earth</a> · Public domain').addTo(map)
  refreshMarker()
  if (marker) map.setView(marker.getLatLng(), 7)
  map.on('click', pick)
  map.on('moveend', refreshMarker)
}
function chooseCentre() { if (map) pick({ latlng: map.getCenter() }) }
function centreSelection() { if (map && marker) map.setView(marker.getLatLng(), Math.max(map.getZoom(), 7)) }
onMounted(() => {
  observer = new ResizeObserver(entries => {
    const { width, height } = entries[0].contentRect
    if (width <= 0 || height <= 0) return
    if (!map) initialize()
    else map.invalidateSize()
  })
  observer.observe(surface.value)
})
watch(() => [props.modelValue?.latitude, props.modelValue?.longitude], refreshMarker)
onBeforeUnmount(() => { observer?.disconnect(); removeGeography?.(); map?.remove(); map = null })
</script>
<template>
  <details class="location-picker">
    <summary>Choose location on map</summary>
    <p>Click a location, or move the map with the arrow keys and choose its centre. You can also enter coordinates in the record fields. Check the address and precision before saving. The offline map shows country outlines; it does not search for street addresses.</p>
    <div class="picker-frame"><div ref="surface" @mousedown.capture="focusMapWithoutScrolling" class="location-picker-surface" aria-label="Choose an approximate geographic location. Arrow keys move the map; plus and minus change zoom." /><span class="picker-crosshair" aria-hidden="true"></span></div>
    <p role="status" aria-live="polite" v-if="Number.isFinite(modelValue?.latitude) && Number.isFinite(modelValue?.longitude)">Selected coordinates {{ modelValue.latitude }}, {{ modelValue.longitude }}</p>
    <div class="location-picker-actions"><NcButton type="button" variant="secondary" size="small" :disabled="disabled" @click="chooseCentre">Use map centre</NcButton><NcButton type="button" variant="tertiary" size="small" :disabled="!Number.isFinite(modelValue?.latitude) || !Number.isFinite(modelValue?.longitude)" @click="centreSelection">Centre on selection</NcButton><NcButton type="button" variant="tertiary" size="small" :disabled="disabled" @click="clear">Clear location</NcButton></div>
  </details>
</template>
<style scoped>
.location-picker { margin: 12px 0; padding: 12px; border: 1px solid var(--color-border); border-radius: 8px; }
.location-picker summary { cursor: pointer; font-weight: 600; }
.location-picker p { margin: 8px 0; font-size: 13px; }
.location-picker-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.location-picker-surface { height: 300px; width: 100%; background: #e8f0f3; isolation: isolate; z-index: 0; }
.picker-frame { position: relative; }
.picker-crosshair { position: absolute; inset: 50% auto auto 50%; transform: translate(-50%,-50%); width: 18px; height: 18px; pointer-events: none; z-index: 1; }
.picker-crosshair::before, .picker-crosshair::after { content: ''; position: absolute; inset: 8px 0; background: #093849; box-shadow: 0 0 0 1px #fff; }
.picker-crosshair::after { transform: rotate(90deg); }
</style>
