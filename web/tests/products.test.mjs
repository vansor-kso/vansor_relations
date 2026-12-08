import assert from 'node:assert/strict'
import test from 'node:test'
import { productConnections, productPortfolio } from '../lib/products/model.js'

const record = (id, kind, data = {}) => ({ id, kind, name: id, status: 'active', data })

test('the product portfolio separates product work from application assessments and removed records', () => {
  const records = ['product', 'idea', 'theme', 'funding'].map(type => record(type, 'initiative', { initiativeType: type }))
  records.push({ ...record('archived', 'initiative', { initiativeType: 'product' }), status: 'archived' })
  records.push({ ...record('deleted', 'initiative', { initiativeType: 'product' }), deletedAt: '2026-12-01' })
  records.push(record('grant', 'funding'), record('unknown', 'initiative'))
  assert.deepEqual(productPortfolio(records).map(item => item.record.id).sort(), ['idea', 'product', 'theme'])
})

test('connections resolve explicit backlinks and relationship endpoints without leaking unavailable records', () => {
  const product = record('Product', 'initiative', { initiativeType: 'product', relatedIds: ['Fund', 'Removed', 'Unavailable'] })
  const fund = record('Fund', 'funding', { relatedId: product.id })
  const organisation = record('Organisation', 'organization')
  const person = record('Person', 'person', { relatedId: product.id })
  const project = record('Project', 'project')
  const edge = record('Organisation link', 'relationship', { sourceId: product.id, targetId: organisation.id })
  const reverse = record('Project link', 'relationship', { sourceId: project.id, targetId: product.id })
  const removed = { ...record('Removed', 'organization'), deletedAt: '2026-12-01' }
  const archived = { ...record('Archived', 'organization', { relatedId: product.id }), status: 'archived' }
  const unrelated = record('Unrelated product', 'initiative', { initiativeType: 'product', relatedId: organisation.id })
  const result = productConnections(product, [product, fund, organisation, person, project, edge, reverse, removed, archived, unrelated])
  assert.deepEqual(result.map(item => item.id), ['Fund', 'Organisation', 'Person', 'Project'])
  assert.equal(result.find(item => item.id === 'Organisation').roles, undefined)
  assert.equal(product.data.relatedIds.length, 3)
})

test('deleted relationship edges cannot reconnect an otherwise unrelated record', () => {
  const product = record('Product', 'initiative', { initiativeType: 'product' })
  const organisation = record('Organisation', 'organization')
  const edge = { ...record('Old link', 'relationship', { sourceId: product.id, targetId: organisation.id }), deletedAt: '2026-12-01' }
  assert.deepEqual(productConnections(product, [product, organisation, edge]), [])
})

test('record lifecycle overrides a stale product stage without changing the order of active work', () => {
  const ratings = value => ({ valueScore: value, easeScore: value, demandScore: value, fitScore: value, confidenceScore: value })
  const active = record('Active', 'initiative', { initiativeType: 'product', stage: 'evaluating', ...ratings(2) })
  const higher = record('Higher', 'initiative', { initiativeType: 'idea', stage: 'evaluating', ...ratings(4) })
  const completed = { ...record('Completed', 'initiative', { initiativeType: 'product', stage: 'evaluating', ...ratings(5) }), status: 'completed' }
  const cancelled = { ...record('Cancelled', 'initiative', { initiativeType: 'theme', ...ratings(5) }), status: 'cancelled' }
  const result = productPortfolio([completed, active, cancelled, higher])
  assert.deepEqual(result.map(item => item.record.id), ['Higher', 'Active', 'Completed'])
  assert.deepEqual(result.map(item => item.inactive), [false, false, true])
})

test('cancelled connections and their relationship edges remain out of product context', () => {
  const product = record('Product', 'initiative', { initiativeType: 'product', relatedId: 'Cancelled fund' })
  const fund = { ...record('Cancelled fund', 'funding'), status: 'cancelled' }
  const organisation = record('Organisation', 'organization')
  const edge = { ...record('Cancelled link', 'relationship', { sourceId: product.id, targetId: organisation.id }), status: 'cancelled' }
  assert.deepEqual(productConnections(product, [product, fund, organisation, edge]), [])
})
