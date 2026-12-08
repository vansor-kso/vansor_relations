import assert from 'node:assert/strict'
import test from 'node:test'
import { filterMapFunding, mapEntries, selectedMapLayers, withinMapBounds } from '../lib/map/layers.js'

const organization = { id: 'org', kind: 'organization', name: 'Research partner', status: 'active', roles: ['Partner'], tags: [], data: {} }
const site = { id: 'site', kind: 'site', name: 'Research office', status: 'active', data: { organizationId: 'org', latitude: 55.7, longitude: 12.6, country: 'Denmark' } }
const fund = { id: 'fund', kind: 'funding', name: 'Research call', status: 'active', ownerId: 'owner', priority: 'high', tags: ['Research'], data: { latitude: 55.7, longitude: 12.6, country: 'Denmark', stage: 'preparing', fundingType: 'grant', deadlines: [{ id: 'main', name: 'Submission', dueAt: '2027-02-01', dateStatus: 'confirmed' }, { id: 'report', name: 'Report', dueAt: '2028-04-01', dateStatus: 'confirmed' }] } }

test('independent map layers support both, either, none and legacy saved views', () => {
  assert.deepEqual(selectedMapLayers(), ['stakeholders', 'funding'])
  assert.deepEqual(selectedMapLayers([]), [])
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
