import assert from 'node:assert/strict'
import test from 'node:test'
import { filterMapFunding, filterMapProducts, mapEntries, productLocationIndex, selectedMapLayers, withinMapBounds } from '../lib/map/layers.js'

const organization = { id: 'org', kind: 'organization', name: 'Research partner', status: 'active', roles: ['Partner'], tags: [], data: {} }
const site = { id: 'site', kind: 'site', name: 'Research office', status: 'active', data: { organizationId: 'org', latitude: 55.7, longitude: 12.6, country: 'Denmark' } }
const fund = { id: 'fund', kind: 'funding', name: 'Research call', status: 'active', ownerId: 'owner', priority: 'high', tags: ['Research'], data: { latitude: 55.7, longitude: 12.6, country: 'Denmark', stage: 'preparing', fundingType: 'grant', deadlines: [{ id: 'main', name: 'Submission', dueAt: '2027-02-01', dateStatus: 'confirmed' }, { id: 'report', name: 'Report', dueAt: '2028-04-01', dateStatus: 'confirmed' }] } }

test('independent map layers support both, either, none and legacy saved views', () => {
  assert.deepEqual(selectedMapLayers(), ['stakeholders', 'funding'])
  assert.deepEqual(selectedMapLayers([]), [])
  assert.deepEqual(selectedMapLayers(['stakeholders', 'funding']), ['stakeholders', 'funding'])
  assert.deepEqual(selectedMapLayers(['products']), ['products'])
  const all = [organization, site, fund]
  for (const [layers, expected] of [[undefined, ['org', 'fund']], [['funding'], ['fund']], [['stakeholders'], ['org']], [[], []]]) {
    assert.deepEqual(mapEntries(all, [organization], [fund], { mapLayers: layers }).points.map(point => point.recordId), expected)
  }
})

test('shared map retains co-located records and direct links without copying them', () => {
  const result = mapEntries([organization, site, fund], [organization], [fund])
  assert.equal(result.points.length, 2)
  assert.equal(result.rows.length, 2)
  assert.equal(result.points[0].record, organization)
  assert.equal(result.points[1].record, fund)
  assert.equal(result.points[1].appearance.iconId, 'investor')
})

test('unlocated funding stays browseable, zero coordinates are valid and invalid locations are not plotted', () => {
  const unknown = { ...fund, id: 'unknown', data: {} }
  const invalid = { ...fund, id: 'invalid', data: { latitude: 100, longitude: 12 } }
  const zero = { ...fund, id: 'zero', data: { latitude: 0, longitude: 0 } }
  const result = mapEntries([], [], [unknown, invalid, zero], { mapLayers: ['funding'] })
  assert.deepEqual(result.points.map(point => point.recordId), ['zero'])
  assert.equal(result.rows.length, 3)
  assert.equal(result.unlocated.length, 2)
})

test('map locations never resurrect absent or archived stakeholders', () => {
  assert.equal(mapEntries([site], [], []).points.length, 0)
  assert.equal(mapEntries([site], [{ ...organization, status: 'archived' }], []).rows.length, 0)
})

test('funding filters combine tags, country, owner, stage and inclusive multiple deadline periods', () => {
  const filters = { country: 'Denmark', tag: 'research', ownerId: 'owner', priority: 'high', fundingStage: 'preparing', fundingType: 'grant', deadlineMode: 'year', deadlineYear: '2028' }
  assert.equal(filterMapFunding([organization, fund], filters).length, 1)
  assert.equal(filterMapFunding([fund], { ...filters, deadlineYear: '2029' }).length, 0)
  assert.equal(filterMapFunding([fund], { ...filters, tag: 'other' }).length, 0)
  assert.equal(filterMapFunding([fund], { ...filters, fundingStage: 'awarded' }).length, 0)
  assert.equal(filterMapFunding([fund], { deadlineMode: 'range', deadlineFrom: '2028-04-01', deadlineTo: '2028-04-01' }).length, 1)
})

test('visible-map bounds handle wrapped worlds and date-line crossings', () => {
  const bounds = { south: -10, north: 10, west: 170, east: 190 }
  assert.equal(withinMapBounds(0, -175, bounds), true)
  assert.equal(withinMapBounds(0, 175, bounds), true)
  assert.equal(withinMapBounds(0, 0, bounds), false)
  assert.equal(withinMapBounds(11, 175, bounds), false)
  assert.equal(withinMapBounds(0, 12, { ...bounds, west: -360, east: 360 }), true)
})

const product = (id, data = {}, extra = {}) => ({ id, kind: 'initiative', name: id, status: 'active', ownerId: 'owner', priority: 'high', tags: ['Research'], data: { initiativeType: 'product', stage: 'planned', ...data }, ...extra })

test('product markers use explicit accessible links, deduplicate sites and retain unlocated ideas', () => {
  const linked = product('Linked product', { relatedIds: ['org', 'site'] })
  const missing = product('Unlocated idea', { initiativeType: 'idea', relatedIds: ['not-readable'], latitude: 50, longitude: 10 })
  const sameTags = { ...organization, id: 'unrelated', tags: ['Research'] }
  const otherSite = { ...site, id: 'unrelated-site', data: { ...site.data, organizationId: 'unrelated' } }
  const assessment = product('Funding assessment', { initiativeType: 'funding', relatedIds: ['org'] })
  const all = [organization, site, linked, missing, sameTags, otherSite, assessment]
  const products = filterMapProducts(all)
  const result = mapEntries(all, [organization], [], { mapLayers: ['products'] }, null, products)
  assert.deepEqual(result.points.map(point => point.recordId), ['Linked product'])
  assert.equal(result.points[0].record, linked)
  assert.equal(result.points[0].category, 'products')
  assert.match(result.points[0].meaning, /Linked (?:stakeholder|site) location/)
  assert.deepEqual(result.rows.map(row => row.record.id), ['Linked product', 'Unlocated idea'])
  assert.deepEqual(result.unlocated.map(row => row.record.id), ['Unlocated idea'])
  assert.match(result.unlocated[0].meaning, /Link a site or stakeholder/)
  assert.equal(productLocationIndex(all).get(linked.id).length, 1, 'direct site plus its stakeholder never duplicates a location')
  assert.equal(mapEntries(all, [], [], { mapLayers: ['stakeholders', 'funding'] }, null, products).rows.length, 0, 'saved two-layer views do not acquire a new layer')
})

test('product locations accept explicit backlinks and relationship endpoints but never transitive work links', () => {
  const direct = product('Direct site', { relatedIds: ['site'] })
  const backlink = product('Backlink')
  const linked = product('Relationship')
  const viaWork = product('Only linked work', { relatedIds: ['project', 'fund', 'Direct site'] })
  const backSite = { ...site, id: 'back-site', data: { ...site.data, relatedIds: ['Backlink'] } }
  const relation = { id: 'relation', kind: 'relationship', status: 'active', data: { sourceId: linked.id, targetId: organization.id } }
  const project = { id: 'project', kind: 'project', status: 'active', data: { relatedIds: ['org', viaWork.id] } }
  const all = [organization, site, direct, backlink, linked, viaWork, backSite, relation, project, { ...fund, data: { ...fund.data, relatedIds: ['org'] } }]
  const index = productLocationIndex(all)
  assert.deepEqual(index.get(direct.id).map(item => item.site.id), ['site'])
  assert.deepEqual(index.get(backlink.id).map(item => item.site.id), ['back-site'])
  assert.deepEqual(index.get(linked.id).map(item => item.site.id), ['site', 'back-site'])
  assert.deepEqual(index.get(viaWork.id), [])
  assert.deepEqual(productLocationIndex(all.filter(record => record.id !== 'org')).get(linked.id), [], 'an inaccessible stakeholder cannot disclose its locations through a dangling link')
  const retired = all.map(record => ['site', 'back-site', 'relation'].includes(record.id) ? { ...record, status: 'archived' } : record)
  assert.equal(productLocationIndex(retired).get(linked.id).length, 0)
})

test('product map filters respect their own stage, common criteria and intersecting saved schedule periods', () => {
  const planned = product('Planned', { relatedIds: ['org'], startAt: '2030-12-01', endAt: '2032-01-15', dueAt: '2032-01-15' })
  const done = product('Finished', { relatedIds: ['org'], stage: 'completed', dueAt: '2031-06-01' })
  const undated = product('Undated', { relatedIds: ['org'] })
  const all = [organization, site, planned, done, undated]
  const filters = { productStage: 'planned', tag: 'research', country: 'Denmark', ownerId: 'owner', priority: 'high', deadlineMode: 'year', deadlineYear: '2031', fundingStage: 'awarded' }
  assert.deepEqual(filterMapProducts(all, all, filters).map(record => record.id), ['Planned'])
  assert.equal(filterMapProducts(all, all, { ...filters, productStage: 'idea' }).length, 0)
  assert.equal(filterMapProducts(all, all, { ...filters, deadlineYear: '2033' }).length, 0)
  assert.equal(filterMapProducts(all, all, { ...filters, ownerId: 'other' }).length, 0)
  assert.equal(filterMapProducts(all, all, { ...filters, country: 'Sweden' }).length, 0)
  assert.equal(filterMapProducts(all, all, { ...filters, tag: 'unrelated' }).length, 0)
  assert.deepEqual(filterMapProducts(all, all, { ...filters, productStage: '', deadlineIncludeCompleted: true }).map(record => record.id), ['Planned', 'Finished'])
  assert.equal(filterMapProducts(all, all, { ...filters, withinMap: true }, { south: -10, north: 10, west: -10, east: 10 }).length, 0)
  assert.equal(filterMapProducts(all, all, { ...filters, withinMap: true }, { south: 50, north: 60, west: 10, east: 15 }).length, 1)
  assert.deepEqual(filterMapProducts([planned], all, { productStage: 'planned' }), [planned], 'search-scoped records cannot be widened by readable location context')
})

test('map coverage filters divide linked products, funding and stakeholders consistently', () => {
  const missing = { ...organization, id: 'no-location' }
  const product = { ...organization, kind: 'initiative', id: 'p', data: { initiativeType: 'product', relatedIds: [site.id] } }
  const emptyFund = { ...fund, id: 'undated', data: {} }
  const records = [organization, missing, site, fund, emptyFund, product]
  const result = mapCoverage => mapEntries(records, [organization, missing], [fund, emptyFund],
    { mapLayers: ['stakeholders', 'funding', 'products'], mapCoverage }, null, [product])
  assert.deepEqual(result('mapped').rows.map(row => row.record.id).sort(), ['fund', 'org', 'p'])
  assert.deepEqual(result('unmapped').rows.map(row => row.record.id).sort(), ['no-location', 'undated'])
  assert.equal(result('unmapped').points.length, 0)
  assert.equal(result('mapped').unlocated.length, 0)
  assert.equal(result('').rows.length, 5)
})
