/** An explicit team rubric, not a financial forecast or an automatic eligibility verdict. */
export const DEFAULT_PRIORITY_WEIGHTS = { valueScore: 25, easeScore: 15, demandScore: 20, fitScore: 30, confidenceScore: 10 }
export const PRIORITY_CRITERIA = [
  { key: 'valueScore', label: 'Value to us', question: 'How valuable would this be for us?', options: ['No useful value', 'Small', 'Limited', 'Useful', 'High', 'Transformative'] },
  { key: 'easeScore', label: 'Ease of delivery', question: 'How easy is it for us to do?', options: ['Not feasible', 'Very difficult', 'Difficult', 'Manageable', 'Easy', 'Ready to execute'] },
  { key: 'demandScore', label: 'Customer / access evidence', question: 'Do we have a customer lined up?', options: ['No demand identified', 'Assumed demand', 'Interested contacts', 'Active customer discussions', 'Customer commitment', 'Signed / paying customer'] },
  { key: 'fitScore', label: 'Strategic fit', question: 'Is this directly in our pathway?', options: ['Outside our direction', 'Weak fit', 'Some connection', 'Supports our direction', 'Strong fit', 'Core to our pathway'] },
  { key: 'confidenceScore', label: 'Evidence strength', question: 'How sure are we about these answers?', options: ['Guesswork', 'Early assumptions', 'Some supporting evidence', 'Several checks', 'Strong evidence', 'Verified with relevant people'] },
]
export const FUNDING_DEMAND_OPTIONS = ['Not eligible', 'Access seems unlikely', 'Eligibility needs checking', 'Requirements appear met', 'Eligibility and partners checked', 'Eligibility confirmed with funder']

/** Reuse only an explicitly selected assessment or a live assessment of this funding record. */
export function existingAssessment(record, records = []) {
  if (record?.kind === 'initiative') return record
  if (record?.kind !== 'funding' || !record.id) return null
  return records.find(item => item.kind === 'initiative' && item.data?.initiativeType === 'funding'
    && !item.deletedAt && !['archived', 'cancelled'].includes(item.status)
    && item.data.relatedId === record.id) || null
}

/** Unknown answers produce a range; they never become a misleading zero or full score. */
export function priorityScore(record, weights = DEFAULT_PRIORITY_WEIGHTS) {
  const usable = validWeights(weights) ? weights : DEFAULT_PRIORITY_WEIGHTS
  let lower = 0; let missingWeight = 0; let answered = 0
  const contributions = PRIORITY_CRITERIA.map(criterion => {
    const raw = record.data?.[criterion.key]; const weight = usable[criterion.key]
    const known = Number.isInteger(raw) && raw >= 0 && raw <= 5
    if (known) answered++
    if (!known) missingWeight += weight
    const points = known ? raw / 5 * weight : 0
    lower += points
    return { ...criterion, rating: known ? raw : null, weight, points: known ? Math.round(points * 10) / 10 : null }
  })
  return { score: missingWeight === 0 ? Math.round(lower) : null, lower: Math.round(lower), upper: Math.round(lower + missingWeight), answered, total: PRIORITY_CRITERIA.length, contributions }
}

export function validWeights(weights) {
  return weights && Object.keys(weights).length === PRIORITY_CRITERIA.length
    && PRIORITY_CRITERIA.every(({ key }) => Number.isInteger(weights[key]) && weights[key] >= 0 && weights[key] <= 100)
    && Object.values(weights).reduce((sum, value) => sum + value, 0) === 100
}

/** Known blockers are visible beside the score and keep an item out of a ready shortlist. */
export function priorityBlockers(record, records = []) {
  const issues = []
  const linked = records.find(item => item.id === record.data?.relatedId)
  if (record.data?.easeScore === 0) issues.push('Not currently feasible')
  if (record.data?.fitScore === 0) issues.push('Outside our pathway')
  if (linked?.kind === 'funding' && linked.data.eligibilityStatus === 'ineligible') issues.push('Not eligible for linked funding')
  if (record.data?.initiativeType === 'funding' && record.data.demandScore === 0) issues.push('Funding access not established')
  return issues
}

/** Completed assessments rank first; incomplete work remains a separate visible queue. */
export function rankPriorities(records, weights, allRecords = records) {
  return records.filter(record => record.kind === 'initiative' && record.status !== 'archived' && !record.deletedAt).map(record => ({ record, ...priorityScore(record, weights), blockers: priorityBlockers(record, allRecords), inactive: ['completed','parked'].includes(record.data?.stage) }))
    .sort((a, b) => Number(a.inactive) - Number(b.inactive) || Number(a.score === null) - Number(b.score === null) || Number(!!a.blockers.length) - Number(!!b.blockers.length) || (b.score ?? -1) - (a.score ?? -1) || a.record.name.localeCompare(b.record.name))
}
