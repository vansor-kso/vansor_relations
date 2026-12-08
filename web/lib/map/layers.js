import { isLocated, roleColor } from '../model.js'
import { hasTag } from '../tags.js'
import { filterFundingView } from '../funding/quick-views.js'
import { locationMeaning, locationSummary } from '../funding/model.js'
import { markerAppearance } from './icons.js'

export const MAP_LAYERS = Object.freeze([
  { id: 'stakeholders', label: 'Stakeholders', icon: 'users' },
  { id: 'funding', label: 'Funding', icon: 'globe' },
])

/** Preserve an explicitly empty selection; old saved views default to both layers. */
export function selectedMapLayers(value) {
  return Array.isArray(value) ? MAP_LAYERS.map(layer => layer.id).filter(id => value.includes(id)) : MAP_LAYERS.map(layer => layer.id)
}

/** Account for world wrapping and a viewport that crosses the date line. */
export function withinMapBounds(latitude, longitude, bounds) {
  if (!bounds) return true
  if (latitude < bounds.south || latitude > bounds.north) return false
  const width = bounds.east - bounds.west
  if (Math.abs(width) >= 360) return true
  const wrap = value => ((value + 180) % 360 + 360) % 360 - 180
  const west = wrap(bounds.west); const east = wrap(bounds.east); const lon = wrap(longitude)
  return west <= east ? lon >= west && lon <= east : lon >= west || lon <= east
}

/** Apply common map criteria and funding-specific criteria to accessible records. */
export function filterMapFunding(records, filters = {}, bounds = null, today) {
  return filterFundingView(records, { ...filters, stage: filters.fundingStage || '', type: filters.fundingType || '' }, today)
    .filter(record => (!filters.priority || record.priority === filters.priority)
      && hasTag(record, filters.tag)
      && (!filters.status || record.status === filters.status)
      && (!filters.withinMap || validMapCoordinates(record.data) && withinMapBounds(record.data.latitude, record.data.longitude, bounds)))
}

/** Reject missing, non-finite and out-of-range coordinates without guessing a location. */
export function validMapCoordinates(data) {
  return Number.isFinite(data?.latitude) && Number.isFinite(data?.longitude)
    && Math.abs(data.latitude) <= 90 && Math.abs(data.longitude) <= 180
}

/** Build one shared geographic view without duplicating stakeholders or funding records. */
export function mapEntries(records = [], entities = [], funding = [], filters = {}, bounds = null) {
  const layers = selectedMapLayers(filters.mapLayers); const points = []; const rows = []
  const active = record => record && !record.deletedAt && !['archived', 'cancelled'].includes(record.status)
  if (layers.includes('stakeholders')) {
    const parents = new Map(entities.filter(active).map(record => [record.id, record]))
    const sites = new Map()
    for (const site of records) {
      const parent = parents.get(site.data?.organizationId || site.data?.personId)
      if (!parent || !active(site) || !isLocated(site) || !validMapCoordinates(site.data)) continue
      if (filters.country && site.data.country !== filters.country) continue
      if (filters.withinMap && !withinMapBounds(site.data.latitude, site.data.longitude, bounds)) continue
      if (!sites.has(parent.id)) sites.set(parent.id, [])
      sites.get(parent.id).push(site)
      points.push({ id: site.id, recordId: parent.id, record: parent, category: 'stakeholders',
        latitude: site.data.latitude, longitude: site.data.longitude,
        location: [site.data.city, site.data.country].filter(Boolean).join(', ') || site.name,
        meaning: 'Stakeholder location', appearance: markerAppearance(parent, site, roleColor(parent.roles?.[0])) })
    }
    for (const record of parents.values()) rows.push({ record, category: 'stakeholders', mapped: sites.has(record.id),
      location: [...new Set((sites.get(record.id) || []).map(site => [site.data.city, site.data.country].filter(Boolean).join(', ')))].filter(Boolean).join(' · ') || 'Location to add' })
  }
  if (layers.includes('funding')) for (const record of funding.filter(active)) {
    const mapped = validMapCoordinates(record.data)
    rows.push({ record, category: 'funding', mapped, location: locationSummary(record) })
    if (mapped) points.push({ id: `funding:${record.id}`, recordId: record.id, record, category: 'funding',
      latitude: record.data.latitude, longitude: record.data.longitude, location: locationSummary(record), meaning: locationMeaning(record),
      appearance: markerAppearance({ data: { mapIcon: 'investor', mapColor: 'purple' } }) })
  }
  rows.sort((a, b) => a.record.name.localeCompare(b.record.name, undefined, { numeric: true, sensitivity: 'base' }))
  return { points, rows, unlocated: rows.filter(row => !row.mapped), mappedCount: new Set(points.map(point => point.recordId)).size }
}
