import { references } from '../model.js'
import { productPriorityBlockers, productPriorityScore } from './scoring.js'

export const PRODUCT_TYPES = ['product', 'idea', 'theme']
export const PRODUCT_STAGES = ['idea', 'evaluating', 'planned', 'in-progress', 'completed', 'parked']

/** Identify visible product work without mixing in funding application assessments. */
export function isProductRecord(record) {
  return record.kind === 'initiative' && PRODUCT_TYPES.includes(record.data?.initiativeType)
    && !['archived', 'cancelled'].includes(record.status) && !record.deletedAt
}

/** Keep the same uncertainty, blockers and completed-work ordering as priorities. */
export function productPortfolio(records = [], weights, allRecords = records, rubric) {
  return records.filter(isProductRecord).map(record => ({ record,
    ...productPriorityScore(record, rubric, weights), blockers: productPriorityBlockers(record, rubric, weights, allRecords),
    inactive: ['completed', 'parked'].includes(record.data?.stage) || ['completed', 'closed'].includes(record.status),
  })).sort((a, b) => Number(a.inactive) - Number(b.inactive) || Number(a.score === null) - Number(b.score === null)
    || Number(!!a.blockers.length) - Number(!!b.blockers.length) || (b.score ?? -1) - (a.score ?? -1) || a.record.name.localeCompare(b.record.name))
}

/** Resolve only explicit connections, including backlinks and relationship endpoints.
 * The supplied records must already be filtered by the current user's access.
 * A shared organisation never makes two products implicitly connected.
 */
export function productConnections(record, records = []) {
  const live = records.filter(other => !other.deletedAt && !['archived', 'cancelled'].includes(other.status))
  const ids = new Set(references(record))
  for (const other of live) {
    if (references(other).includes(record.id)) ids.add(other.id)
    if (other.kind !== 'relationship') continue
    if (other.data?.sourceId === record.id) ids.add(other.data.targetId)
    if (other.data?.targetId === record.id) ids.add(other.data.sourceId)
  }
  const order = { funding: 0, organization: 1, person: 2, project: 3, initiative: 4 }
  return live.filter(other => other.id !== record.id && other.kind !== 'relationship' && ids.has(other.id))
    .sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || a.name.localeCompare(b.name))
}
