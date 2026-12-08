import { PRODUCT_STAGES } from './model.js'

export const PRODUCT_SORTS = [
  { id: 'priority-desc', label: 'Priority: highest first' },
  { id: 'priority-asc', label: 'Priority: lowest first' },
  { id: 'name', label: 'Name A–Z' },
  { id: 'trl', label: 'TRL: highest first' },
  { id: 'date', label: 'Next decision date' },
]

/** Filter one canonical portfolio; products and ideas never become duplicate records. */
export function filterProductPortfolio(items = [], { category = '', stage = '', line = '' } = {}) {
  return items.filter(item => (!category || item.record.data.initiativeType === category)
    && (!stage || (item.record.data.stage || 'evaluating') === stage)
    && (!line || item.record.data.productLine === line))
}

/** Sort without inventing unknown scores or moving inactive work ahead of active items. */
export function sortProductPortfolio(items = [], order = 'priority-desc') {
  const known = (a, b) => Number(a === null || a === undefined) - Number(b === null || b === undefined)
  return [...items].sort((a, b) => {
    const inactive = Number(Boolean(a.inactive)) - Number(Boolean(b.inactive))
    if (inactive) return inactive
    let comparison = 0
    if (order === 'name') comparison = a.record.name.localeCompare(b.record.name)
    else if (order === 'trl') {
      const left = a.record.data.trl; const right = b.record.data.trl
      comparison = known(left, right) || (right ?? 0) - (left ?? 0)
    } else if (order === 'date') {
      comparison = (a.record.data.dueAt || '9999').localeCompare(b.record.data.dueAt || '9999')
    } else {
      comparison = known(a.score, b.score) || (order === 'priority-asc' ? (a.score ?? 0) - (b.score ?? 0) : (b.score ?? 0) - (a.score ?? 0))
    }
    return comparison || a.record.name.localeCompare(b.record.name) || String(a.record.id).localeCompare(String(b.record.id))
  })
}

/** Present a decision shortlist only when all answers are known and no blocker is recorded. */
export function productOverview(items = []) {
  const ranked = sortProductPortfolio(items)
  const active = ranked.filter(item => !item.inactive && !['closed', 'completed', 'cancelled', 'archived'].includes(item.record.status))
  const complete = item => item.score !== null && item.answered === item.total
  const ready = active.filter(item => complete(item) && !item.blockers.length)
  const products = ranked.filter(item => item.record.data.initiativeType === 'product')
  const ideas = active.filter(item => item.record.data.initiativeType === 'idea')
  return {
    products, ideas,
    counts: {
      products: products.length,
      ideas: ranked.filter(item => item.record.data.initiativeType === 'idea').length,
      themes: ranked.filter(item => item.record.data.initiativeType === 'theme').length,
      active: active.length,
      inProgress: active.filter(item => item.record.data.stage === 'in-progress').length,
      needsAssessment: active.filter(item => !complete(item)).length,
      blocked: active.filter(item => item.blockers.length).length,
    },
    topProducts: ready.filter(item => item.record.data.initiativeType === 'product').slice(0, 3),
    topIdeas: ready.filter(item => item.record.data.initiativeType === 'idea').slice(0, 3),
    needsAssessment: active.filter(item => !complete(item)),
    blocked: active.filter(item => item.blockers.length),
    stages: PRODUCT_STAGES.map(id => ({ id, count: ranked.filter(item => (item.record.data.stage || 'evaluating') === id).length })),
  }
}
