<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import land from '../../assets/land.json'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { DATE_STATUS_LABELS, FUNDING_COLORS, deadlineSummary, fundingAmount, fundingDateStatus, hasFundingLocation, locationMeaning, locationSummary } from '../../lib/funding/model.js'
import { titleCase } from '../../lib/model.js'

const props = defineProps({ records: { type: Array, default: () => [] }, selectedId: String, canEdit: Boolean })
const emit = defineEmits(['select', 'assess', 'create'])
const surface = ref(null); const groupIds = ref([]); const listLimit = ref(30)
let map; let markers; let observer
const mapped = computed(() => props.records.filter(hasFundingLocation))
const visible = computed(() => groupIds.value.length ? props.records.filter(record => groupIds.value.includes(record.id)) : props.records)
const groupLabel = computed(() => visible.value.length ? locationSummary(visible.value[0]) : '')

function fitAll() {
  if (!mapped.value.length) return map?.fitBounds([[-55, -140], [75, 140]])
  map.fitBounds(L.latLngBounds(mapped.value.map(record => [record.data.latitude, record.data.longitude])), { padding: [55, 55], maxZoom: 7 })
}
/** Cluster at every zoom; opportunities sharing an office always remain selectable. */
function draw() {
  if (!map || !markers) return
  markers.clearLayers()
  const groups = new Map()
  for (const record of mapped.value) {
    const point = map.project([record.data.latitude, record.data.longitude])
    const key = `${Math.floor(point.x / 42)}:${Math.floor(point.y / 42)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(record)
  }
  for (const group of groups.values()) {
    const cluster = group.length > 1; const first = group[0]
    const latitude = group.reduce((sum, record) => sum + record.data.latitude, 0) / group.length
    const longitude = group.reduce((sum, record) => sum + record.data.longitude, 0) / group.length
    const color = cluster ? '#00679e' : FUNDING_COLORS[fundingDateStatus(first)] || '#71818c'
    const selected = group.some(record => record.id === props.selectedId || groupIds.value.includes(record.id))
    const icon = L.divIcon({ className: 'vansor-pin-container', html: `<span class="vansor-map-pin ${cluster ? 'cluster-pin' : ''} ${selected ? 'selected-pin' : ''}" style="--pin-color:${color}">${cluster ? group.length : '<span></span>'}</span>`, iconSize: [cluster ? 36 : 24, cluster ? 36 : 24], iconAnchor: [cluster ? 18 : 12, cluster ? 18 : 12] })
    const label = cluster ? `${group.length} funding routes near ${locationSummary(first)}. Show opportunities.` : `${first.name} · ${locationSummary(first)} · ${locationMeaning(first)}`
    const marker = L.marker([latitude, longitude], { icon, keyboard: true, title: label, alt: label })
    const tooltip = document.createElement('span'); tooltip.textContent = label
    marker.bindTooltip(tooltip, { direction: 'top', offset: [0, -12], className: 'vansor-tooltip' })
    marker.on('click', () => { groupIds.value = group.map(record => record.id); listLimit.value = 30; if (!cluster) emit('select', first.id); else map.setView([latitude, longitude], Math.min(map.getZoom() + 1, 7)) })
    marker.addTo(markers)
  }
}
onMounted(() => {
  map = L.map(surface.value, { zoomControl: false, attributionControl: false, minZoom: 1, maxZoom: 10, worldCopyJump: true }).setView([54, 13], 3)
  L.control.zoom({ position: 'topleft' }).addTo(map)
  L.control.attribution({ position: 'bottomleft', prefix: false }).addAttribution('Geography: <a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noopener noreferrer">Natural Earth</a>').addTo(map)
  L.geoJSON(land, { interactive: false, style: { color: '#b5c6cf', weight: 0.8, fillColor: '#dce5e9', fillOpacity: 1 } }).addTo(map)
  markers = L.layerGroup().addTo(map); map.on('moveend zoomend', draw)
  observer = new ResizeObserver(() => map?.invalidateSize()); observer.observe(surface.value)
  draw()
})
watch(() => props.records, () => { groupIds.value = []; listLimit.value = 30; draw() })
watch(() => [props.selectedId, groupIds.value], draw)
onBeforeUnmount(() => { observer?.disconnect(); map?.remove() })
</script>
<template>
  <div class="funding-map-layout">
    <section class="funding-map-panel" aria-label="Funding world map">
      <div ref="surface" class="funding-map-surface" aria-label="Interactive funding map. Drag to pan, use plus and minus to zoom." />
      <div class="funding-map-controls"><NcButton size="small" variant="secondary" @click="fitAll">Fit results</NcButton><NcButton size="small" variant="secondary" @click="map.fitBounds([[35,-18],[71,40]])">Europe</NcButton></div>
      <div class="funding-map-note"><strong>Select a point to explore funding</strong><span>Locations show funder offices or country references. Open an opportunity to check where you can apply.</span><small v-if="mapped.length !== records.length">{{ records.length - mapped.length }} without a map location remain in the list.</small></div>
    </section>
    <section class="funding-results" aria-label="Funding opportunities">
      <div class="funding-results-heading"><h3>{{ groupIds.length ? groupLabel : 'Matching opportunities' }}</h3><span>{{ visible.length }}</span><button v-if="groupIds.length" class="text-button" @click="groupIds = []">Show all</button></div>
      <div class="funding-results-scroll">
        <article v-for="record in visible.slice(0,listLimit)" :key="record.id" class="funding-result" :class="{ selected: selectedId === record.id }">
          <div class="section-line"><small>{{ record.data.sourceReference || titleCase(record.data.level || 'call') }}</small><span class="funding-certainty" :style="{ '--certainty-color': FUNDING_COLORS[fundingDateStatus(record)] }">{{ DATE_STATUS_LABELS[fundingDateStatus(record)] || 'Unknown' }}</span></div>
          <button class="funding-result-title" @click="emit('select', record.id)">{{ record.name }}</button>
          <div class="funding-result-location"><Icon name="pin" :size="16" /><span>{{ locationSummary(record) }}</span></div>
          <p class="funding-amount">{{ fundingAmount(record) }}</p>
          <div class="funding-result-footer"><span><Icon name="clock" :size="15" />{{ deadlineSummary(record) }}</span><button v-if="canEdit" class="text-button" @click="emit('assess', record)">Assess</button></div>
        </article>
        <div v-if="!visible.length" class="empty-state"><Icon name="filter" :size="32" /><h3>No matching funding</h3><p>Try another place or date, or clear the filters above.</p><NcButton v-if="canEdit" variant="primary" @click="emit('create', 'funding')">Add funding</NcButton></div>
        <NcButton v-if="listLimit < visible.length" wide variant="tertiary" @click="listLimit += 30">Show more ({{ visible.length - listLimit }} remaining)</NcButton>
      </div>
    </section>
  </div>
</template>
