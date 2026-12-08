import assert from 'node:assert/strict'
import test from 'node:test'
import { searchContextForView, PRIMARY_NAVIGATION, STAKEHOLDER_VIEWS, WORK_VIEWS, resolveView, sectionForView, fundingViewForFilters } from '../lib/navigation.js'

test('network queries stay in the same context across map, address book and mindmap', () => {
  const network = ['map', ...STAKEHOLDER_VIEWS].map(searchContextForView)
  assert.equal(new Set(network).size, 1)
  assert.notEqual(searchContextForView('map'), searchContextForView('products'))
  assert.notEqual(searchContextForView('address-book'), searchContextForView('funding-overview'))
})

test('local funding and work presentations retain their primary search context', () => {
  assert.equal(new Set(['funding-overview', 'funding-opportunities', 'funding-gantt', 'funding-priorities', 'funding-applications'].map(searchContextForView)).size, 1)
  assert.equal(new Set(WORK_VIEWS.map(view => searchContextForView(view.id))).size, 1)
  assert.equal(searchContextForView('products'), searchContextForView('products'))
})

test('unrelated primary portfolios cannot inherit a hidden query from each other', () => {
  const contexts = PRIMARY_NAVIGATION.filter(view => view.id !== 'address-book').map(view => searchContextForView(view.id))
  assert.equal(new Set(contexts).size, contexts.length)
  for (const support of ['settings', 'review', 'reports']) {
    assert.notEqual(searchContextForView(support), searchContextForView('products'))
    assert.notEqual(searchContextForView(support), searchContextForView('map'))
  }
})

test('funding opens on its overview and old map links resolve to the main map', () => {
  assert.equal(PRIMARY_NAVIGATION.find(item => item.section === 'funding').id, 'funding-overview')
  assert.equal(resolveView('funding-map'), 'map')
  assert.equal(sectionForView('funding-map'), 'map')
  assert.equal(searchContextForView('funding-map'), searchContextForView('map'))
})

test('empty ownership scope opens funding overview while a real drill-down opens opportunities', () => {
  assert.equal(fundingViewForFilters({ ownerId: '' }), 'funding-overview')
  assert.equal(fundingViewForFilters({ ownerId: 'owner' }), 'funding-opportunities')
  assert.equal(fundingViewForFilters({ stage: 'preparing' }), 'funding-opportunities')
})
