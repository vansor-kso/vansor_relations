<script setup>
import { uniqueTags } from '../lib/tags.js'
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import Icon from './Icon.vue'
import DeadlineFilters from './map/DeadlineFilters.vue'
import MapResults from './map/MapResults.vue'
import { MAP_LAYERS, mapEntries, selectedMapLayers } from '../lib/map/layers.js'
import { roleColor, titleCase, DEFAULT_ROLES } from '../lib/model.js'
import { isLiveLocation, isLiveRecord } from '../lib/stakeholders.js'
import { PRODUCT_STAGES, isProductRecord } from '../lib/products/model.js'
import { productRoadmap, roadmapYears } from '../lib/products/roadmap.js'
import { deadlineRange } from '../lib/map/deadlines.js'
import { markerAppearance, markerBadgeHtml, markerIconSvg } from '../lib/map/icons.js'
import { focusMapWithoutScrolling, locationBounds, visibleLongitude, tooltipOffset } from '../lib/map/geometry.js'
import { offlineGeography } from '../lib/map/offline.js'

const props = defineProps({ records: Array, entities: Array, fundingRecords: { type: Array, default: () => [] }, productRecords: { type: Array, default: () => [] }, currentBounds: Object, filters: Object, members: Array, selectedId: String, canEdit: Boolean, roles: Array, targetBounds: Object, savedViews: { type: Array, default: () => [] } })
const emit = defineEmits(['select', 'filter', 'create', 'bounds', 'directory', 'import', 'save-view', 'apply-view'])
const surface = ref(null); const showFilters = ref(false); const showResults = ref(false); const clusterIds = ref([])
const filterPanel = ref(null); const resultsPanel = ref(null)
let map; let markers; let resizeObserver; let removeGeography
const layers = computed(() => selectedMapLayers(props.filters.mapLayers))
const entries = computed(() => mapEntries(props.records, props.entities, props.fundingRecords, props.filters, props.currentBounds, props.productRecords))
const productYears = computed(() => layers.value.includes('products') ? roadmapYears(productRoadmap(props.records).items).map(item => item.year) : [])
const resultRows = computed(() => clusterIds.value.length ? entries.value.rows.filter(row => clusterIds.value.includes(row.record.id)) : entries.value.rows)
const statuses = computed(() => [...new Set(props.records.filter(record => isLiveRecord(record)
  && (['organization', 'person', 'funding'].includes(record.kind) || isProductRecord(record)))
  .map(record => record.status).filter(Boolean))].sort())
const countries = computed(() => [...new Set(props.records.filter(record => ['site', 'funding'].includes(record.kind)).map(record => record.data?.country).filter(Boolean))].sort())
const fundingTypes = computed(() => [...new Set(props.records.filter(record => record.kind === 'funding').map(record => record.data?.fundingType).filter(Boolean))].sort())
const entitiesById = computed(() => new Map(props.entities.map(r => [r.id, r])))
const sites = computed(() => props.records.filter(site => isLiveLocation(site) && entitiesById.value.has(site.data.organizationId || site.data.personId)))
const legend = computed(() => (props.roles || DEFAULT_ROLES).filter(role => props.entities.some(r => r.roles?.includes(role))))
const dateRange = computed(() => deadlineRange(props.filters))
const advancedKeys = ['mapCoverage', 'priority', 'ownerId', 'region', 'quality', 'country', 'industry', 'status', 'fundingStage', 'fundingType', 'eligibility', 'certainty', 'productStage']
const industries = computed(() => [...new Set(props.records.filter(record => ['organization', 'person'].includes(record.kind)).map(record => record.data?.industry).filter(Boolean))].sort())
const tags = computed(() => uniqueTags(props.records.filter(record => ['organization', 'person', 'funding'].includes(record.kind) || isProductRecord(record)).flatMap(record => record.tags || [])).sort((a, b) => a.localeCompare(b)))
const advancedCount = computed(() => advancedKeys.filter(key => props.filters[key]).length + Number(props.filters.withinMap))
const filterCount = computed(() => Number(Boolean(props.filters.role)) + Number(Boolean(props.filters.tag)) + Number(Boolean(props.filters.entityKind && props.filters.entityKind !== 'all')) + advancedCount.value + Number(dateRange.value.active))
const inheritedFilters = computed(() => ['country', 'industry', 'status', 'quality', 'region'].filter(key => props.filters[key]).map(key => ({ key, label: `${({ quality: 'Attention', status: 'Status', region: 'Region', industry: 'Industry', country: 'Country' })[key]}: ${props.filters[key]}` })))
const customSymbols = computed(() => [...new Map(sites.value.map(site => {
  const parent = entitiesById.value.get(site.data.organizationId || site.data.personId)
  const appearance = markerAppearance(parent, site, roleColor(parent?.roles?.[0]))
  return [appearance.iconId, appearance]
}).filter(([id]) => id)).values()])
const hasCustomColors = computed(() => sites.value.some(site => site.data.mapColor || entitiesById.value.get(site.data.organizationId || site.data.personId)?.data?.mapColor))

/** Clear visible and inherited criteria together so the map cannot stay silently narrowed. */
function clearFilters() {
  emit('filter', { ...props.filters, ...Object.fromEntries(['role', 'tag', ...advancedKeys].map(key => [key, ''])), entityKind: 'all', withinMap: false, deadlineMode: 'all', deadlineFrom: '', deadlineTo: '', deadlineIncludeCompleted: false })
}

/** Toggle independent map layers without moving to another section. */
function toggleLayer(id, checked) { setFilter('mapLayers', MAP_LAYERS.map(layer => layer.id).filter(value => value === id ? checked : layers.value.includes(value))) }
function setFilter(key, value) {
  const next = { ...props.filters, [key]: value }
  if (key === 'mapCoverage' && value === 'unmapped') {
    next.withinMap = false
    browse()
  }
  if (key === 'withinMap' && value && next.mapCoverage === 'unmapped') next.mapCoverage = ''
  emit('filter', next)
}
/** Give the opened record one primary panel while keeping browse/filter tools available. */
function closeSecondaryPanels() { showResults.value = false; showFilters.value = false; clusterIds.value = [] }
function select(id) { closeSecondaryPanels(); emit('select', id) }
/** Avoid overlapping the selected record with a second list of markers. */
function browse(ids = []) {
  if (props.selectedId) emit('select', null)
  showFilters.value = false
  clusterIds.value = ids
  showResults.value = true
}
/** Constrain long labels to the map even when the map is narrower than the page. */
function placeTooltip(event) {
  const element = event.tooltip.getElement()
  if (!element || !surface.value) return
  const bounds = surface.value.getBoundingClientRect()
  const visible = { left: Math.max(0, bounds.left), right: Math.min(window.innerWidth, bounds.right),
    top: Math.max(0, bounds.top), bottom: Math.min(window.innerHeight, bounds.bottom) }
  element.style.translate = 'none'
  element.style.maxWidth = Math.max(0, Math.min(320, visible.right - visible.left - 16)) + 'px'
  element.style.maxHeight = Math.max(0, visible.bottom - visible.top - 16) + 'px'
  const { x, y } = tooltipOffset(visible, element.getBoundingClientRect())
  element.style.translate = x + 'px ' + y + 'px'
}
function sendBounds() {
  if (!map) return
  const bounds = map.getBounds()
  emit('bounds', { south: bounds.getSouth(), west: bounds.getWest(), north: bounds.getNorth(), east: bounds.getEast() })
  drawMarkers()
}
function preset(area) {
  if (area === 'world') map.fitBounds([[-58, -150], [78, 150]], { padding: [25, 30] })
  if (area === 'europe') map.fitBounds([[38, -28], [70, 38]], { padding: [30, 40] })
  if (area === 'nordic') map.fitBounds([[52, -28], [71, 33]], { padding: [30, 40] })
}
function fitAll() {
  if (!entries.value.points.length) return preset('world')
  map.fitBounds(locationBounds(entries.value.points, map.getCenter().lng), { padding: [60, 75], maxZoom: 7 })
}
/** Cluster at every zoom; co-located records remain selectable in a shared list. */
function drawMarkers() {
  if (!map || !markers) return
  markers.clearLayers()
  const groups = new Map()
  for (const point of entries.value.points) {
    const longitude = visibleLongitude(point.longitude, map.getCenter().lng)
    const projected = map.project([point.latitude, longitude])
    const key = `${Math.floor(projected.x / 44)}:${Math.floor(projected.y / 44)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push({ ...point, longitude })
  }
  for (const group of groups.values()) {
    const first = group[0]; const clustered = group.length > 1
    const lat = group.reduce((sum, point) => sum + point.latitude, 0) / group.length
    const lng = group.reduce((sum, point) => sum + point.longitude, 0) / group.length
    const fundingOnly = group.every(point => point.category === 'funding')
    const selected = group.some(point => point.recordId === props.selectedId)
    const size = clustered ? 36 : first.appearance.custom ? 34 : 24
    const html = clustered ? `<span class="vansor-map-pin cluster-pin ${fundingOnly ? 'funding-cluster' : ''} ${selected ? 'selected-pin' : ''}">${group.length}</span>` : markerBadgeHtml(first.appearance, selected)
    const icon = L.divIcon({ className: 'vansor-pin-container', html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] })
    const categorySummary = MAP_LAYERS.map(layer => ({ label: layer.id === 'products' ? 'linked product locations' : layer.id === 'funding' ? 'funding locations' : 'stakeholder locations', count: group.filter(point => point.category === layer.id).length }))
      .filter(item => item.count).map(item => `${item.count} ${item.label}`).join(' · ')
    const label = clustered ? `${group.length} locations: ${categorySummary}. Show records.`
      : `${first.record.name} · ${first.location} · ${first.meaning}`
    const marker = L.marker([lat, lng], { icon, keyboard: true, alt: label })
    const tooltip = document.createElement('div'); tooltip.className = 'vansor-tooltip-content'
    const heading = document.createElement('strong'); heading.textContent = clustered ? `${group.length} locations` : first.record.name
    const detail = document.createElement('span'); detail.textContent = clustered ? categorySummary : [first.location, first.meaning].filter(Boolean).join(' · ')
    tooltip.append(heading, detail)
    marker.bindTooltip(tooltip, { direction: 'auto', offset: [0, -8], className: 'vansor-tooltip', opacity: 1 })
    marker.on('tooltipopen', placeTooltip)
    marker.on('click', () => {
      marker.closeTooltip()
      const ids = [...new Set(group.map(point => point.recordId))]
      if (ids.length === 1) select(ids[0])
      else browse(ids)
    })
    marker.addTo(markers)
    const element = marker.getElement()
    // Leaflet's divIcon does not apply alt text. Native title would duplicate the tooltip.
    element.setAttribute('aria-label', label)
    element.addEventListener('keydown', event => {
      if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); marker.fire('click') }
    })
  }
}
onMounted(() => {
  // ResizeObserver handles the actual container. Leaflet's window listener can otherwise
  // dispatch a delayed moveend after navigation has removed the map pane.
  map = L.map(surface.value, { trackResize: false, zoomControl: false, attributionControl: false, minZoom: 1, maxZoom: 9, worldCopyJump: true, zoomSnap: 0.5 }).setView([44, 5], 2.5)
  L.control.zoom({ position: 'topleft' }).addTo(map)
  L.control.attribution({ position: 'bottomleft', prefix: false }).addAttribution('Geography: <a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noopener noreferrer">Natural Earth</a> · Public domain').addTo(map)
  removeGeography = offlineGeography(map, { grid: true })
  markers = L.layerGroup().addTo(map)
  map.on('moveend zoomend', sendBounds)
  resizeObserver = new ResizeObserver(entries => {
    // A full record temporarily hides this view; retain the map centre until visible again.
    const { width, height } = entries[0].contentRect
    if (width > 0 && height > 0) map?.invalidateSize()
  })
  resizeObserver.observe(surface.value)
  if (props.targetBounds) map.fitBounds([[props.targetBounds.south, props.targetBounds.west], [props.targetBounds.north, props.targetBounds.east]], { padding: [20, 20] })
  drawMarkers(); sendBounds()
})
watch(() => [props.entities, props.fundingRecords, props.productRecords, props.records], () => {
  const available = new Set(entries.value.rows.map(row => row.record.id))
  clusterIds.value = clusterIds.value.filter(id => available.has(id))
  drawMarkers()
}, { deep: true })
// Stacked controls can put a newly opened panel below the fold on a phone.
watch(showResults, open => { if (open) resultsPanel.value?.$el.scrollIntoView({ block: 'nearest' }) }, { flush: 'post' })
watch(showFilters, open => { if (open) filterPanel.value?.scrollIntoView({ block: 'nearest' }) }, { flush: 'post' })
watch(() => props.filters, () => { clusterIds.value = []; drawMarkers() }, { deep: true })
watch(() => props.selectedId, id => { if (id) closeSecondaryPanels(); drawMarkers() })
watch(() => props.targetBounds, bounds => { if (map && bounds) map.fitBounds([[bounds.south, bounds.west], [bounds.north, bounds.east]], { padding: [20, 20] }) })
onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  map?.off('moveend zoomend', sendBounds)
  removeGeography?.()
  map?.remove()
  map = null
  markers = null
})
</script>

<template>
  <section class="map-page" aria-label="Workspace map">
    <header class="map-page-heading">
      <div><h2>Your workspace on the map</h2><p>Choose what to show, then open a marker for its details, dates and documents.</p></div>
      <div class="button-row wrap">
        <NcActions force-menu force-name menu-name="Map options" aria-label="Map options" variant="tertiary" size="small">
          <template #icon><Icon name="layers" :size="18" /></template>
          <NcActionButton close-after-click v-if="canEdit" @click="emit('import')">Import CSV</NcActionButton>
          <NcActionButton close-after-click v-if="canEdit" @click="emit('save-view')">Save current view</NcActionButton>
          <NcActionButton close-after-click v-for="item in savedViews" :key="item.id" @click="emit('apply-view', item)">{{ item.name }}</NcActionButton>
          <NcActionButton close-after-click v-if="!canEdit && !savedViews.length" disabled>No saved views</NcActionButton>
        </NcActions>
        <NcActions v-if="canEdit" force-menu force-name menu-name="Add to map" aria-label="Add to map" variant="primary">
          <template #icon><Icon name="plus" :size="18" /></template>
          <NcActionButton close-after-click @click="emit('create', 'organization')">Organisation</NcActionButton>
          <NcActionButton close-after-click @click="emit('create', 'person')">Person</NcActionButton>
          <NcActionButton close-after-click @click="emit('create', 'site')">Stakeholder location</NcActionButton>
          <NcActionButton close-after-click @click="emit('create', 'funding')">Funding opportunity</NcActionButton>
          <NcActionButton close-after-click @click="emit('create', 'initiative')">Product or idea</NcActionButton>
        </NcActions>
      </div>
    </header>
    <div class="map-layer-bar" aria-label="Map categories">
      <span>Show on map</span>
      <label v-for="layer in MAP_LAYERS" :key="layer.id" :class="{ active: layers.includes(layer.id) }"><input type="checkbox" :checked="layers.includes(layer.id)" @change="toggleLayer(layer.id, $event.target.checked)" /><Icon :name="layer.icon" :size="18" /><strong>{{ layer.label }}</strong><small>{{ layer.id === 'funding' ? fundingRecords.length : layer.id === 'products' ? productRecords.length : entities.length }}</small></label>
      <NcButton variant="tertiary" size="small" :aria-expanded="showFilters" aria-controls="map-filter-panel" @click="showFilters = !showFilters"><template #icon><Icon name="filter" :size="17" /></template>Filters{{ filterCount ? ` (${filterCount})` : '' }}</NcButton>
      <NcButton variant="tertiary" size="small" :pressed="showResults" @click="showResults ? closeSecondaryPanels() : browse()">Browse records</NcButton>
    </div>
    <div v-if="filterCount" class="map-active-summary" role="status">
      <span>{{ filterCount }} active {{ filterCount === 1 ? 'filter' : 'filters' }}<template v-if="filters.role"> · {{ filters.role }}</template><template v-if="dateRange.active"> · {{ dateRange.error ? 'Check deadline period' : dateRange.label }}</template></span>
      <NcButton size="small" variant="tertiary" @click="showFilters = true">Review filters</NcButton><NcButton size="small" variant="tertiary" @click="clearFilters">Clear filters</NcButton>
    </div>
    <div class="map-tools">
      <div class="map-location-summary">
        <strong>{{ entries.mappedCount }} mapped {{ entries.mappedCount === 1 ? 'record' : 'records' }}</strong>
        <span>{{ entries.points.length }} {{ entries.points.length === 1 ? 'location' : 'locations' }}</span>
        <button v-if="entries.unlocated.length" class="text-button" @click="browse(entries.unlocated.map(row => row.record.id))">{{ entries.unlocated.length }} {{ entries.unlocated.length === 1 ? 'needs' : 'need' }} a location</button>
      </div>
      <div class="map-presets" aria-label="Map regions">
        <label class="sr-only" for="map-region">Map region</label><select id="map-region" aria-label="Map region" @change="preset($event.target.value)"><option value="" disabled selected>Jump to region</option><option value="world">World</option><option value="europe">Europe</option><option value="nordic">Nordic</option></select>
        <NcButton size="small" variant="tertiary" aria-label="Fit all matching locations" @click="fitAll"><template #icon><Icon name="target" :size="18" /></template>Fit markers</NcButton>
      </div>
    </div>
    <div class="map-explorer" :class="{ 'with-results': showResults }">
    <div class="map-workspace">
      <div ref="surface" @mousedown.capture="focusMapWithoutScrolling" class="map-surface" aria-label="Interactive map. Use the zoom buttons or drag to pan." />
      <aside v-if="showFilters" ref="filterPanel" id="map-filter-panel" class="map-filters" aria-label="Map filters">
        <div class="map-filter-heading"><span><Icon name="filter" :size="17" /> Filter map</span><NcButton variant="tertiary" size="small" aria-label="Close map filters" @click="showFilters = false"><template #icon><Icon name="close" :size="17" /></template></NcButton></div>
        <div v-if="showFilters" class="map-filter-fields">
          <label><span>Location coverage</span><select :value="filters.mapCoverage || ''" @change="setFilter('mapCoverage', $event.target.value)"><option value="">All records</option><option value="mapped">With map markers</option><option value="unmapped">Need a location</option></select></label>
          <label v-if="layers.includes('stakeholders')"><span>Stakeholder type</span><select :value="filters.entityKind || 'all'" @change="setFilter('entityKind', $event.target.value)"><option value="all">Organisations & people</option><option value="organization">Organisations</option><option value="person">People with locations</option></select></label>
          <label v-if="layers.includes('stakeholders')"><span>Stakeholder relationship</span><select :value="filters.role" @change="setFilter('role', $event.target.value)"><option value="">All relationships</option><option v-for="role in roles || DEFAULT_ROLES" :key="role">{{ role }}</option></select></label>
          <label v-if="tags.length || filters.tag"><span>Tag</span><select :value="filters.tag || ''" @change="setFilter('tag', $event.target.value)"><option value="">All tags</option><option v-for="tag in tags" :key="tag">{{ tag }}</option></select></label>
          <label><span>Country</span><select :value="filters.country || ''" @change="setFilter('country', $event.target.value)"><option value="">All countries</option><option v-for="country in countries" :key="country">{{ country }}</option></select></label>
          <label v-if="layers.includes('funding')"><span>Funding stage</span><select :value="filters.fundingStage || ''" @change="setFilter('fundingStage', $event.target.value)"><option value="">All stages</option><option v-for="stage in ['researching','eligible','preparing','submitted','awarded','rejected','withdrawn','closed']" :key="stage" :value="stage">{{ stage.charAt(0).toUpperCase() + stage.slice(1) }}</option></select></label>
          <label v-if="layers.includes('products')"><span>Product stage</span><select :value="filters.productStage || ''" @change="setFilter('productStage', $event.target.value)"><option value="">All stages</option><option v-for="stage in PRODUCT_STAGES" :key="stage" :value="stage">{{ titleCase(stage) }}</option></select></label>
          <DeadlineFilters :model-value="filters" :records="records" :additional-years="productYears" help="Matches stakeholder work dates, funding application and reporting dates, and saved product schedules. Estimates retain their recorded certainty." @update:model-value="emit('filter', $event)" />
          <details class="map-advanced"><summary>More filters{{ advancedCount ? ` (${advancedCount} active)` : '' }}</summary>
            <div class="filter-pair"><label><span>Importance</span><select :value="filters.priority" @change="setFilter('priority', $event.target.value)"><option value="">Any</option><option value="critical">Critical</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></label><label><span>Owner</span><select :value="filters.ownerId" @change="setFilter('ownerId', $event.target.value)"><option value="">Everyone</option><option v-for="member in members" :key="member.userId" :value="member.userId">{{ member.displayName }}</option></select></label></div>
            <label><span>Record status</span><select :value="filters.status || ''" @change="setFilter('status', $event.target.value)"><option value="">All statuses</option><option v-for="status in statuses" :key="status" :value="status">{{ titleCase(status) }}</option></select></label>
            <label v-if="layers.includes('funding') && fundingTypes.length"><span>Funding instrument</span><select :value="filters.fundingType || ''" @change="setFilter('fundingType', $event.target.value)"><option value="">All instruments</option><option v-for="type in fundingTypes" :key="type">{{ type }}</option></select></label>
            <label v-if="layers.includes('stakeholders')"><span>Industry</span><select :value="filters.industry || ''" @change="setFilter('industry', $event.target.value)"><option value="">All industries</option><option v-for="industry in industries" :key="industry">{{ industry }}</option></select></label>
            <label v-if="layers.includes('stakeholders')"><span>Contact attention</span><select :value="filters.quality || ''" @change="setFilter('quality', $event.target.value)"><option value="">All records</option><option value="stale">Contact review due</option><option value="has-followup">Open follow-up</option><option value="no-followup">No follow-up</option><option value="located">Has coordinates</option><option value="unlocated">No coordinates</option><option value="unverified">Not verified</option></select></label>
            <label v-if="layers.includes('funding')"><span>Eligibility</span><select :value="filters.eligibility || ''" @change="setFilter('eligibility', $event.target.value)"><option value="">All eligibility states</option><option value="eligible">Eligible</option><option value="check">Needs checking</option><option value="ineligible">Ineligible</option></select></label>
            <label v-if="layers.includes('funding')"><span>Date certainty</span><select :value="filters.certainty || ''" @change="setFilter('certainty', $event.target.value)"><option value="">All date types</option><option value="confirmed">Confirmed</option><option value="provisional">Provisional</option><option value="planned">Planned</option><option value="window">Estimated window</option><option value="unknown">Unknown</option></select></label>
            <label class="checkbox-label"><input type="checkbox" :checked="filters.withinMap" @change="setFilter('withinMap', $event.target.checked)" />Only the visible map area</label>
            <div v-if="inheritedFilters.length" class="map-inherited-filters"><span>From your saved or directory view</span><NcButton v-for="item in inheritedFilters" :key="item.key" size="small" variant="tertiary" :aria-label="`Remove ${item.label}`" @click="setFilter(item.key, '')"><template #icon><Icon name="close" :size="14" /></template>{{ item.label }}</NcButton></div>
          </details>
          <div class="map-filter-footer"><span>{{ entries.rows.length }} matching records</span><button v-if="filterCount" class="text-button" @click="clearFilters">Clear filters</button></div>
        </div>
      </aside>

      <div v-if="entries.rows.length && !entries.points.length && !showResults && !showFilters" class="map-empty"><h3>These records need locations</h3><p>Open the list to review records and add coordinates or linked sites.</p><NcButton variant="secondary" @click="browse()">Show records</NcButton></div>
      <div v-if="!entries.rows.length" class="map-empty"><Icon name="globe" :size="32" /><h3>{{ !layers.length ? 'Choose a map category' : dateRange.error ? 'Choose a deadline period' : 'No matching records' }}</h3><p>{{ !layers.length ? 'Select one or more categories above.' : dateRange.error || (dateRange.active ? 'No linked dates match this period.' : 'Clear a filter or add a record to get started.') }}</p><NcButton v-if="filterCount" variant="secondary" @click="clearFilters">Clear filters</NcButton><NcButton v-else-if="canEdit && layers.length" variant="primary" @click="emit('create', layers.length === 1 && layers[0] === 'products' ? 'initiative' : layers.length === 1 && layers[0] === 'funding' ? 'funding' : 'organization')">{{ layers.length === 1 && layers[0] === 'products' ? 'Add product or idea' : layers.length === 1 && layers[0] === 'funding' ? 'Add funding' : 'Add organisation' }}</NcButton></div>
    </div>
    <MapResults v-if="showResults" ref="resultsPanel" :rows="resultRows" :can-edit="canEdit" @location="emit('create', 'site', $event)" :selected-id="selectedId" :cluster="Boolean(clusterIds.length)" @select="select" @clear-cluster="clusterIds = []" @close="showResults = false; clusterIds = []" />
    </div>
      <details class="map-legend"><summary>Map legend</summary><p v-if="layers.includes('products')" class="map-legend-note">Orange product symbols show explicitly linked sites or stakeholder locations. Open the product to review its connections.</p><p v-if="layers.includes('funding')" class="map-legend-note">Purple investment symbols are funding opportunities. A location can be a funder office or a reference area; it does not establish eligibility.</p><p v-if="hasCustomColors || customSymbols.length" class="map-legend-note">Custom symbols and colours are chosen on each stakeholder or location. Numbered circles group nearby locations.</p><div v-if="layers.includes('stakeholders') && customSymbols.length" class="map-symbol-legend"><span v-for="symbol in customSymbols" :key="symbol.iconId"><i v-html="markerIconSvg(symbol.iconId)"></i>{{ symbol.iconLabel }}</span></div><p v-if="layers.includes('stakeholders') && (hasCustomColors || customSymbols.length)" class="map-legend-subheading">Automatic relationship colours</p><div v-if="layers.includes('stakeholders')"><button v-for="role in legend" :key="role" :class="{ active: filters.role === role }" :aria-pressed="filters.role === role" @click="setFilter('role', filters.role === role ? '' : role)"><i :style="{ background: roleColor(role) }"></i>{{ role }}</button></div></details>
  </section>
</template>
