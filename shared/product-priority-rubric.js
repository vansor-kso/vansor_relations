/** Versioned product scoring contract. Funding retains its separate five-question rubric. */
export const MAX_PRODUCT_CRITERIA = 12
export const PRODUCT_BUILTIN_KEYS = ['valueScore', 'easeScore', 'demandScore', 'fitScore', 'confidenceScore']
const weights = [25, 15, 20, 30, 10]
const definitions = [
  ['Value to us', 'How valuable would this be for us?', ['No useful value', 'Small', 'Limited', 'Useful', 'High', 'Transformative']],
  ['Ease of delivery', 'How easy is it for us to do?', ['Not feasible', 'Very difficult', 'Difficult', 'Manageable', 'Easy', 'Ready to execute']],
  ['Customer evidence', 'Do we have a customer lined up?', ['No demand identified', 'Assumed demand', 'Interested contacts', 'Active customer discussions', 'Customer commitment', 'Signed / paying customer']],
  ['Strategic fit', 'Is this directly in our pathway?', ['Outside our direction', 'Weak fit', 'Some connection', 'Supports our direction', 'Strong fit', 'Core to our pathway']],
  ['Evidence strength', 'How sure are we about these answers?', ['Guesswork', 'Early assumptions', 'Some supporting evidence', 'Several checks', 'Strong evidence', 'Verified with relevant people']],
]
const customKey = /^custom_[A-Za-z0-9][A-Za-z0-9_-]{0,55}$/
const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const fail = (message, field = 'productPriorityRubric') => { throw Object.assign(new Error(message), { field }) }
const validText = (value, limit) => typeof value === 'string' && value.trim().length > 0 && [...value].length <= limit && !value.includes('\0')

/** Return a fresh factory rubric; callers may safely edit their copy. */
export function defaultProductPriorityRubric() {
  return { version: 1, criteria: PRODUCT_BUILTIN_KEYS.map((key, index) => ({
    key, label: definitions[index][0], question: definitions[index][1],
    weight: weights[index], enabled: true, options: [...definitions[index][2]],
  })) }
}

/** Validate every saved definition, retaining stable keys and explicit rating anchors. */
export function normalizeProductPriorityRubric(value) {
  if (value === null) return null
  if (!object(value) || Object.keys(value).some(key => !['version', 'criteria'].includes(key)) || value.version !== 1
    || !Array.isArray(value.criteria) || value.criteria.length < 5 || value.criteria.length > MAX_PRODUCT_CRITERIA) {
    fail('Use scoring version 1 with all five built-in criteria and at most seven custom criteria.')
  }
  const seen = new Set()
  const criteria = value.criteria.map((item, index) => {
    const field = `productPriorityRubric.criteria.${index}`
    if (!object(item) || Object.keys(item).some(key => !['key', 'label', 'question', 'weight', 'enabled', 'options'].includes(key))) fail('Use supported scoring fields.', field)
    if (typeof item.key !== 'string' || (!PRODUCT_BUILTIN_KEYS.includes(item.key) && !customKey.test(item.key)) || seen.has(item.key)) fail('Every criterion needs a unique stable built-in or custom_ identifier.', field + '.key')
    seen.add(item.key)
    if (!validText(item.label, 80)) fail('Give every criterion a label of at most 80 characters.', field + '.label')
    if (!validText(item.question, 240)) fail('Give every criterion a question of at most 240 characters.', field + '.question')
    if (typeof item.enabled !== 'boolean') fail('Criterion enabled must be true or false.', field + '.enabled')
    if (!Number.isInteger(item.weight) || item.weight < 0 || item.weight > 100) fail('Weights must be whole percentages between 0 and 100.', field + '.weight')
    if (!Array.isArray(item.options) || item.options.length !== 6 || !item.options.every(label => validText(label, 80))) fail('Provide six rating labels, for 0 through 5, of at most 80 characters each.', field + '.options')
    return { key: item.key, label: item.label.trim(), question: item.question.trim(), weight: item.weight, enabled: item.enabled, options: item.options.map(label => label.trim()) }
  })
  if (!PRODUCT_BUILTIN_KEYS.every(key => seen.has(key))) fail('Keep the five built-in criteria; disable a criterion instead of removing its identity.')
  if (criteria.reduce((sum, item) => sum + (item.enabled ? item.weight : 0), 0) !== 100) fail('Enabled weights must total 100%. Adjust weights before saving.')
  return { version: 1, criteria }
}

/** Null uses the former workspace percentages, so installing this feature preserves scores. */
export function resolveProductPriorityRubric(value, legacyWeights) {
  if (value != null) return normalizeProductPriorityRubric(value)
  const result = defaultProductPriorityRubric()
  const valid = object(legacyWeights) && Object.keys(legacyWeights).length === 5
    && PRODUCT_BUILTIN_KEYS.every(key => Number.isInteger(legacyWeights[key]) && legacyWeights[key] >= 0 && legacyWeights[key] <= 100)
    && Object.values(legacyWeights).reduce((sum, weight) => sum + weight, 0) === 100
  if (valid) for (const criterion of result.criteria) criterion.weight = legacyWeights[criterion.key]
  return result
}

/** Keep custom answers bounded, including answers to retired criteria for later restoration. */
export function normalizeProductPriorityRatings(value) {
  if (!object(value) || Object.keys(value).length > 32) fail('Custom priority answers must be an object with at most 32 entries.', 'priorityRatings')
  for (const [key, rating] of Object.entries(value)) {
    if (!customKey.test(key) || !(rating === null || (Number.isInteger(rating) && rating >= 0 && rating <= 5))) fail('Use stable custom_ keys with a whole 0–5 answer or null for unknown.', 'priorityRatings')
  }
  return { ...value }
}

/** Built-in answers retain their original fields; custom answers never reuse those identities. */
export function productPriorityRating(record, key) {
  return PRODUCT_BUILTIN_KEYS.includes(key) ? record.data?.[key] : record.data?.priorityRatings?.[key]
}
