import { isProductRecord, productConnections, PRODUCT_STAGES } from './model.js'
import { commercialEstimate } from './roadmap.js'
import { productPriorityBlockers, productPriorityScore } from './scoring.js'

const GROUPS = [
  { id: 'funding', label: 'Funding', kinds: ['funding'] },
  { id: 'stakeholders', label: 'Stakeholders', kinds: ['organization', 'person', 'site'] },
  { id: 'delivery', label: 'Delivery & evidence', kinds: ['task', 'project', 'document', 'agreement', 'opportunity', 'interaction'] },
  { id: 'products', label: 'Related products & ideas', kinds: ['initiative'] },
]

/** Count only actual accessible portfolio records, retaining empty stages. */
export function productStageGroups(records = []) {
  const products = records.filter(isProductRecord)
  return PRODUCT_STAGES.map(id => ({ id, records: products.filter(record => (record.data.stage || 'evaluating') === id) }))
}

/** A selected stage filters both the roadmap cards and canonical timeline. */
export function productsAtStage(records = [], stage = '') {
  return records.filter(isProductRecord).filter(record => !stage || (record.data.stage || 'evaluating') === stage)
}

/** Derive diagrams from saved ratings and explicit links, keeping unknowns visible.
 * Records must already be filtered by the current user's access. No shared tag
 * or organisation implicitly creates a product, funding or partner connection.
 */
export function productVisuals(record, records = [], rubric, weights) {
  const data = record.data || {}
  const connections = productConnections(record, records)
  const trl = value => Number.isInteger(value) && value >= 1 && value <= 9 ? value : null
  return {
    currentTrl: trl(data.trl), targetTrl: trl(data.targetTrl),
    priority: productPriorityScore(record, rubric, weights),
    blockers: productPriorityBlockers(record, rubric, weights, records),
    commercial: commercialEstimate(record),
    groups: GROUPS.map(group => ({ ...group, records: connections.filter(other => group.kinds.includes(other.kind)
      && (group.id !== 'products' || isProductRecord(other))) })),
  }
}
