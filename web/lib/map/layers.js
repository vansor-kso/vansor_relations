import { isLocated, references, roleColor } from '../model.js'
import { hasTag } from '../tags.js'
import { isLiveRecord } from '../stakeholders.js'
import { isProductRecord } from '../products/model.js'
import { productRoadmap } from '../products/roadmap.js'
import { filterFundingView } from '../funding/quick-views.js'
import { locationMeaning, locationSummary } from '../funding/model.js'
import { deadlineRange } from './deadlines.js'
import { markerAppearance } from './icons.js'

export const MAP_LAYERS = Object.freeze([
  { id: 'stakeholders', label: 'Stakeholders', icon: 'users' },
  { id: 'funding', label: 'Funding', icon: 'globe' },
  { id: 'products', label: 'Products', icon: 'target' },
])

/** Preserve explicit selections; older views without a selection keep their original two layers. */
export function selectedMapLayers(value) {
  return Array.isArray(value) ? MAP_LAYERS.map(layer => layer.id).filter(id => value.includes(id)) : ['stakeholders', 'funding']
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

/** Index only explicit product-to-site/stakeholder links and their accessible locations.
 * Backlinks and relationship endpoints are explicit links too. Shared tags, funding,
 * projects or another product never supply a product location.
 */
export function productLocationIndex(records = []) {
  const live = records.filter(isLiveRecord)
  const byId = new Map(live.map(record => [record.id, record]))
  const products = new Map(live.filter(isProductRecord).map(record => [record.id, new Set()]))
  const sites = new Map()
  const locationKinds = new Set(['site', 'organization', 'person'])
  for (const record of live) if (record.kind === 'site') {
    const owner = record.data?.organizationId || record.data?.personId
    if (!sites.has(owner)) sites.set(owner, [])
    sites.get(owner).push(record)
  }
  const connect = (sourceId, targetId) => {
    if (products.has(sourceId) && locationKinds.has(byId.get(targetId)?.kind)) products.get(sourceId).add(targetId)
    if (products.has(targetId) && locationKinds.has(byId.get(sourceId)?.kind)) products.get(targetId).add(sourceId)
  }
  for (const record of live) {
    for (const id of references(record)) connect(record.id, id)
    if (record.kind === 'relationship') connect(record.data?.sourceId, record.data?.targetId)
  }
  return new Map([...products].map(([id, linkedIds]) => {
    const found = new Map()
    for (const linkedId of linkedIds) {
      const linked = byId.get(linkedId)
      for (const site of linked.kind === 'site' ? [linked] : sites.get(linkedId) || []) {
        if (!found.has(site.id)) found.set(site.id, { site, linked })
      }
    }
    return [id, [...found.values()]]
  }))
}

/** Keep common criteria and product stage/schedule filters independent of funding stages. */
export function filterMapProducts(records, allRecords = records, filters = {}, bounds = null) {
  const locations = filters.country || filters.withinMap ? productLocationIndex(allRecords) : null
  const range = deadlineRange(filters)
  return records.filter(isProductRecord).filter(record => {
    if (filters.productStage && (record.data.stage || 'evaluating') !== filters.productStage) return false
    if ((filters.ownerId && record.ownerId !== filters.ownerId) || (filters.priority && record.priority !== filters.priority)) return false
    if ((filters.status && record.status !== filters.status) || !hasTag(record, filters.tag)) return false
    if (locations && !(locations.get(record.id) || []).some(({ site }) => (!filters.country || site.data?.country === filters.country)
      && (!filters.withinMap || validMapCoordinates(site.data) && withinMapBounds(site.data.latitude, site.data.longitude, bounds)))) return false
    if (!range.active) return true
    if (range.error || !range.includeCompleted && ['completed', 'closed', 'done'].includes(record.status)) return false
    return productRoadmap([record]).items.some(item => (range.includeCompleted || !item.completed) && item.start <= range.to && item.end >= range.from)
  })
}

/** Build a geographic view whose markers always select the original records. */
export function mapEntries(records = [], entities = [], funding = [], filters = {}, bounds = null, products = []) {
  const layers = selectedMapLayers(filters.mapLayers); const points = []; const rows = []
  const active = isLiveRecord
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
  if (layers.includes('products')) {
    const locations = productLocationIndex(records)
    for (const record of products.filter(isProductRecord)) {
      const linked = (locations.get(record.id) || []).filter(({ site }) => (!filters.country || site.data?.country === filters.country)
        && (!filters.withinMap || validMapCoordinates(site.data) && withinMapBounds(site.data.latitude, site.data.longitude, bounds)))
      const mapped = linked.filter(({ site }) => validMapCoordinates(site.data))
      const place = site => [site.data?.city, site.data?.country].filter(Boolean).join(', ') || site.name
      rows.push({ record, category: 'products', mapped: mapped.length > 0,
        location: [...new Set(linked.map(({ site }) => place(site)))].join(' · ') || 'No linked location',
        meaning: linked.length ? 'Location of an explicitly linked site or stakeholder' : 'Link a site or stakeholder with a location to map this product' })
      for (const { site, linked: source } of mapped) points.push({ id: `product:${record.id}:${site.id}`, recordId: record.id, record, category: 'products',
        latitude: site.data.latitude, longitude: site.data.longitude, location: place(site),
        meaning: `Linked ${source.kind === 'site' ? 'site' : 'stakeholder'} location · ${source.name}`,
        appearance: markerAppearance({ data: { mapIcon: 'hardware', mapColor: 'orange' } }) })
    }
  }
  rows.sort((a, b) => a.record.name.localeCompare(b.record.name, undefined, { numeric: true, sensitivity: 'base' }))
  const unlocated = rows.filter(row => !row.mapped)
  const mappedCount = rows.length - unlocated.length
  if (filters.mapCoverage === 'unmapped') return { points: [], rows: unlocated, unlocated, mappedCount: 0 }
  if (filters.mapCoverage === 'mapped') return { points, rows: rows.filter(row => row.mapped), unlocated: [], mappedCount }
  return { points, rows, unlocated, mappedCount }
}
