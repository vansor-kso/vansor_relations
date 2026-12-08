import { productPriorityRating, resolveProductPriorityRubric } from '../../../shared/product-priority-rubric.js'

/** Only positive, enabled weights contribute to the score or its completeness. */
export function activeProductCriteria(rubric, legacyWeights) {
  return resolveProductPriorityRubric(rubric, legacyWeights).criteria.filter(item => item.enabled && item.weight > 0)
}

/** Unknown product answers retain an explicit lower/upper range, never an invented rating. */
export function productPriorityScore(record, rubric, legacyWeights) {
  let lower = 0; let missingWeight = 0; let answered = 0
  const contributions = activeProductCriteria(rubric, legacyWeights).map(criterion => {
    const rating = productPriorityRating(record, criterion.key)
    const known = Number.isInteger(rating) && rating >= 0 && rating <= 5
    if (known) answered++
    else missingWeight += criterion.weight
    const points = known ? rating / 5 * criterion.weight : 0
    lower += points
    return { ...criterion, rating: known ? rating : null, points: known ? Math.round(points * 10) / 10 : null }
  })
  return { score: missingWeight === 0 ? Math.round(lower) : null, lower: Math.round(lower), upper: Math.round(lower + missingWeight), answered, total: contributions.length, contributions }
}

/** Default zero-answer blockers apply only while their original criterion is active. */
export function productPriorityBlockers(record, rubric, legacyWeights, records = []) {
  const keys = new Set(activeProductCriteria(rubric, legacyWeights).map(item => item.key))
  const issues = []
  if (keys.has('easeScore') && record.data?.easeScore === 0) issues.push('Not currently feasible')
  if (keys.has('fitScore') && record.data?.fitScore === 0) issues.push('Outside our pathway')
  const linked = records.find(item => item.id === record.data?.relatedId)
  if (linked?.kind === 'funding' && linked.data?.eligibilityStatus === 'ineligible') issues.push('Not eligible for linked funding')
  return issues
}
