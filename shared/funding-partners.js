/** Funding consortium requirements and assignments, with evidence kept distinct from commitment. */
export const PARTNER_STATUSES = ['suggested', 'shortlisted', 'confirmed', 'declined']
const needFields = ['id', 'title', 'description', 'tags', 'organizationTypes', 'countries', 'minimumCount', 'required', 'sourceUrl']
const assignmentFields = ['id', 'needId', 'stakeholderId', 'status', 'role', 'matchReason', 'evidence', 'workPlan', 'deliverables', 'budgetAmount', 'currency', 'effortDays', 'taskIds', 'notes']

function fail(field, message) { const error = new Error(message); error.field = field; throw error }
function object(value, fields, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !fields.includes(key))) fail(path, 'Use only the supported fields for this entry.')
}
function text(value, path, maximum, required = false) {
  if (value == null) value = ''
  if (typeof value !== 'string' || value.length > maximum || value.includes('\0')) fail(path, `Enter text of at most ${maximum} characters.`)
  const result = value.trim()
  if (required && !result) fail(path, 'Enter a value for this required field.')
  return result
}
function list(value, limit, path) {
  if (!Array.isArray(value) || value.length > limit) fail(path, `Use a list of at most ${limit} entries.`)
  return value
}
function identity(value, seen, path) {
  const id = value ?? crypto.randomUUID()
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || seen.has(id)) fail(path, 'Use a unique identifier of at most 64 letters, digits, hyphens or underscores.')
  seen.add(id)
  return id
}
function strings(value, path, maximum = 30, length = 100) {
  return [...new Set(list(value, maximum, path).map((item, index) => text(item, `${path}.${index}`, length, true)))]
}
function amount(value, path, maximum) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > maximum) fail(path, `Enter a number from 0 to ${maximum}, or leave an unknown amount blank.`)
  return value
}

/** Normalize stable requirement IDs; preserve the old partnerRequirements free-text field separately. */
export function normalizePartnerNeeds(value) {
  const seen = new Set()
  return list(value, 50, 'partnerNeeds').map((input, index) => {
    const path = `partnerNeeds.${index}`
    object(input, needFields, path)
    const minimumCount = input.minimumCount ?? 1; const required = input.required ?? true
    if (!Number.isInteger(minimumCount) || minimumCount < 1 || minimumCount > 100) fail(`${path}.minimumCount`, 'Enter a whole number from 1 to 100.')
    if (typeof required !== 'boolean') fail(`${path}.required`, 'Required must be true or false.')
    const result = { id: identity(input.id, seen, `${path}.id`), title: text(input.title, `${path}.title`, 180, true),
      description: text(input.description, `${path}.description`, 4000), tags: strings(input.tags ?? [], `${path}.tags`),
      organizationTypes: strings(input.organizationTypes ?? [], `${path}.organizationTypes`), countries: strings(input.countries ?? [], `${path}.countries`),
      minimumCount, required, sourceUrl: text(input.sourceUrl, `${path}.sourceUrl`, 2048) }
    if (result.sourceUrl) {
      let url
      try { url = new URL(result.sourceUrl) } catch { fail(`${path}.sourceUrl`, 'Use a complete http or https source link.') }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) fail(`${path}.sourceUrl`, 'Use a complete http or https source link without credentials.')
    }
    return result
  })
}

/** Validate assignment facts without turning a tag match or saved draft into a confirmed partner. */
export function normalizePartnerAssignments(value, needs) {
  const seen = new Set(); const pairs = new Set(); const needIds = new Set(needs.map(need => need.id))
  return list(value, 200, 'partnerAssignments').map((input, index) => {
    const path = `partnerAssignments.${index}`
    object(input, assignmentFields, path)
    const needId = text(input.needId, `${path}.needId`, 64, true)
    if (!needIds.has(needId)) fail(`${path}.needId`, 'Select a partner requirement from this funding record.')
    const stakeholderId = text(input.stakeholderId, `${path}.stakeholderId`, 64, true)
    const pair = JSON.stringify([needId, stakeholderId])
    if (pairs.has(pair)) fail(`${path}.stakeholderId`, 'This stakeholder is already assigned to this requirement. Update its existing entry.')
    pairs.add(pair)
    const status = input.status ?? 'suggested'
    if (!PARTNER_STATUSES.includes(status)) fail(`${path}.status`, 'Choose suggested, shortlisted, confirmed or declined.')
    const result = { id: identity(input.id, seen, `${path}.id`), needId, stakeholderId, status,
      role: text(input.role, `${path}.role`, 180), budgetAmount: amount(input.budgetAmount, `${path}.budgetAmount`, 1e12),
      currency: text(input.currency, `${path}.currency`, 3), effortDays: amount(input.effortDays, `${path}.effortDays`, 100000),
      taskIds: strings(input.taskIds ?? [], `${path}.taskIds`, 100, 64) }
    for (const field of ['matchReason', 'evidence', 'workPlan', 'deliverables', 'notes']) result[field] = text(input[field], `${path}.${field}`, 8000)
    if ((result.currency && !/^[A-Z]{3}$/.test(result.currency)) || (result.budgetAmount !== null && !result.currency)) fail(`${path}.currency`, 'Use a three-letter uppercase currency code for any budget amount.')
    return result
  })
}

/** Validate both arrays together so deleting a need cannot leave dangling assignments. */
export function normalizeFundingPartners(data) {
  const partnerNeeds = normalizePartnerNeeds(data.partnerNeeds ?? [])
  return { partnerNeeds, partnerAssignments: normalizePartnerAssignments(data.partnerAssignments ?? [], partnerNeeds) }
}

const normalizedTag = value => String(value).trim().toLocaleLowerCase('en')

/** Suggest only from records already accessible to the caller; matching is not eligibility or consent. */
export function suggestPartnerCandidates(fundingRecord, accessibleRecords, needId = null) {
  const fundingTags = new Map((fundingRecord.tags || []).map(tag => [normalizedTag(tag), tag]))
  const needs = (fundingRecord.data?.partnerNeeds || []).filter(need => !needId || need.id === needId)
  const needTags = new Map(needs.flatMap(need => need.tags || []).map(tag => [normalizedTag(tag), tag]))
  const assignments = fundingRecord.data?.partnerAssignments || []
  return accessibleRecords.filter(record => ['organization', 'person'].includes(record.kind) && !record.deletedAt && !['archived', 'cancelled'].includes(record.status))
    .map(record => {
      const tags = new Set((record.tags || []).map(normalizedTag))
      const expertise = new Set((record.data?.expertiseTags || []).map(normalizedTag))
      const matchedFunding = [...fundingTags].filter(([key]) => tags.has(key)).map(([, tag]) => tag)
      const matchedNeeds = [...needTags].filter(([key]) => tags.has(key)).map(([, tag]) => tag)
      const matchedExpertise = [...new Map([...needTags, ...fundingTags])].filter(([key]) => expertise.has(key)).map(([, tag]) => tag)
      const matchedTags = [...new Map([...matchedNeeds, ...matchedFunding, ...matchedExpertise].map(tag => [normalizedTag(tag), tag])).values()]
      return { record, matchedTags, needTags: matchedNeeds, fundingTags: matchedFunding, expertiseTags: matchedExpertise,
        reasons: [matchedNeeds.length ? `Requirement tags: ${matchedNeeds.join(', ')}` : '', matchedFunding.length ? `Funding tags: ${matchedFunding.join(', ')}` : '', matchedExpertise.length ? `Profile expertise: ${matchedExpertise.join(', ')}` : ''].filter(Boolean),
        doNotContact: record.data?.doNotContact === true,
        existingAssignmentIds: assignments.filter(item => item.stakeholderId === record.id && (!needId || item.needId === needId)).map(item => item.id) }
    }).filter(candidate => candidate.matchedTags.length)
    .sort((a, b) => b.needTags.length - a.needTags.length || b.matchedTags.length - a.matchedTags.length || a.record.name.localeCompare(b.record.name))
}

/** Count explicitly confirmed unique stakeholders, with optional needs shown but not blocking coverage. */
export function partnerCoverage(fundingRecord) {
  const assignments = fundingRecord.data?.partnerAssignments || []
  const needs = (fundingRecord.data?.partnerNeeds || []).map(need => {
    const linked = assignments.filter(item => item.needId === need.id)
    const confirmedCount = new Set(linked.filter(item => item.status === 'confirmed').map(item => item.stakeholderId)).size
    const shortlistedCount = new Set(linked.filter(item => item.status === 'shortlisted').map(item => item.stakeholderId)).size
    const remaining = Math.max(0, (need.minimumCount ?? 1) - confirmedCount)
    return { need, confirmedCount, shortlistedCount, remaining, complete: remaining === 0 }
  })
  const required = needs.filter(item => item.need.required !== false)
  const coveredCount = required.filter(item => item.complete).length
  return { needs, requiredCount: required.length, coveredCount, missingCount: required.length - coveredCount, complete: required.length > 0 && coveredCount === required.length }
}
