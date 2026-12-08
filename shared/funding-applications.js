/** Canonical application facts shared by browser imports and the review backend. */
export const FUNDING_APPLICATION_STATUSES = ['draft', 'submitted', 'awarded', 'rejected', 'withdrawn']
export const FUNDING_APPLICATION_LIMIT = 50
const applicationFields = ['id', 'name', 'status', 'reference', 'currency', 'requestedAmount', 'submittedAt', 'decisionExpectedAt', 'decisionAt', 'awardedAmount', 'notes', 'sourceUrl', 'scheduledDates', 'payments']
const dateFields = ['id', 'label', 'dueAt', 'category', 'notes', 'completed']
const paymentFields = ['id', 'amount', 'receivedAt', 'reference', 'notes']
const dateCategories = ['meeting', 'proposal', 'follow-up', 'decision', 'delivery', 'review', 'other']

/** Identify the exact application field without coupling validation to a transport. */
function fail(field, message) {
  const error = new Error(message)
  error.field = field
  throw error
}
function object(value, fields, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !fields.includes(key))) fail(path, 'Use only the supported fields for this entry.')
}
function text(value, path, maximum, required = false) {
  if (value == null && !required) return ''
  if (typeof value !== 'string' || value.length > maximum || value.includes('\0')) fail(path, `Enter text of at most ${maximum} characters.`)
  const result = value.trim()
  if (required && !result) fail(path, 'Give this entry a name.')
  return result
}
function identity(value, seen, path) {
  const id = value ?? crypto.randomUUID()
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || seen.has(id)) fail(path, 'Use a unique identifier of at most 64 letters, digits, hyphens or underscores.')
  seen.add(id)
  return id
}
function amount(value, path, required = false) {
  if (value == null && !required) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1e12) fail(path, 'Enter a finite amount from 0 to 1,000,000,000,000; leave unknown amounts blank.')
  return value
}
function date(value, path, required = false) {
  if ((value == null || value === '') && !required) return ''
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.test(value)) fail(path, 'Enter an ISO date or a timestamp with an explicit time zone.')
  const calendar = new Date(`${value.slice(0, 10)}T12:00:00Z`)
  if (!Number.isFinite(calendar.valueOf()) || calendar.toISOString().slice(0, 10) !== value.slice(0, 10) || !Number.isFinite(Date.parse(value))) fail(path, 'Enter a real calendar date.')
  return value
}
function list(value, limit, path) {
  if (!Array.isArray(value) || value.length > limit) fail(path, `Use a list of at most ${limit} entries.`)
  return value
}

/** Keep each named obligation independent of the application's decision status. */
function scheduledDates(value, path) {
  const seen = new Set()
  return list(value, 100, path).map((input, index) => {
    const key = `${path}.${index}`
    object(input, dateFields, key)
    const category = input.category ?? 'other'; const completed = input.completed ?? false
    if (!dateCategories.includes(category)) fail(`${key}.category`, 'Choose a supported date category.')
    if (typeof completed !== 'boolean') fail(`${key}.completed`, 'Completion must be true or false.')
    return { id: identity(input.id, seen, `${key}.id`), label: text(input.label, `${key}.label`, 180, true),
      dueAt: date(input.dueAt, `${key}.dueAt`, true), category, completed, notes: text(input.notes, `${key}.notes`, 4000) }
  })
}

/** A receipt is an actual payment, never an inferred award or estimated amount. */
function payments(value, path) {
  const seen = new Set()
  return list(value, 100, path).map((input, index) => {
    const key = `${path}.${index}`
    object(input, paymentFields, key)
    return { id: identity(input.id, seen, `${key}.id`), amount: amount(input.amount, `${key}.amount`, true),
      receivedAt: date(input.receivedAt, `${key}.receivedAt`, true), reference: text(input.reference, `${key}.reference`, 2048), notes: text(input.notes, `${key}.notes`, 4000) }
  })
}

/** Validate a detached copy; IDs survive edits, reordering and Calendar reconciliation. */
export function normalizeFundingApplications(value) {
  const seen = new Set()
  return list(value, FUNDING_APPLICATION_LIMIT, 'applications').map((input, index) => {
    const key = `applications.${index}`
    object(input, applicationFields, key)
    const status = input.status ?? 'draft'
    if (!FUNDING_APPLICATION_STATUSES.includes(status)) fail(`${key}.status`, 'Choose draft, submitted, awarded, rejected or withdrawn.')
    const currency = text(input.currency, `${key}.currency`, 3)
    if (currency && !/^[A-Z]{3}$/.test(currency)) fail(`${key}.currency`, 'Use a three-letter uppercase currency code, such as EUR.')
    const result = { id: identity(input.id, seen, `${key}.id`), name: text(input.name, `${key}.name`, 255, true), status, currency,
      reference: text(input.reference, `${key}.reference`, 2048), notes: text(input.notes, `${key}.notes`, 4000),
      sourceUrl: text(input.sourceUrl, `${key}.sourceUrl`, 2048), requestedAmount: amount(input.requestedAmount, `${key}.requestedAmount`),
      awardedAmount: amount(input.awardedAmount, `${key}.awardedAmount`),
      submittedAt: date(input.submittedAt, `${key}.submittedAt`), decisionExpectedAt: date(input.decisionExpectedAt, `${key}.decisionExpectedAt`), decisionAt: date(input.decisionAt, `${key}.decisionAt`),
      scheduledDates: scheduledDates(input.scheduledDates ?? [], `${key}.scheduledDates`), payments: payments(input.payments ?? [], `${key}.payments`) }
    if (!currency && (result.requestedAmount !== null || result.awardedAmount !== null || result.payments.length)) fail(`${key}.currency`, 'Choose a currency for the requested amount, award or payments.')
    if (result.sourceUrl) {
      let url
      try { url = new URL(result.sourceUrl) } catch { fail(`${key}.sourceUrl`, 'Use a complete http or https link.') }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) fail(`${key}.sourceUrl`, 'Use a complete http or https link without credentials.')
    }
    return result
  })
}

/** Derive saved to-do dates; accepting an award never completes reporting obligations. */
export function fundingApplicationDates(record) {
  const result = []
  for (const application of record.data?.applications || []) {
    const prefix = `application:${application.id}`
    if (application.decisionExpectedAt) result.push({ id: `${prefix}:decision`, applicationId: application.id,
      label: `${application.name} · expected decision`, dueAt: application.decisionExpectedAt,
      completed: ['awarded', 'rejected', 'withdrawn'].includes(application.status), category: 'decision', estimated: true })
    for (const item of application.scheduledDates || []) result.push({ ...item, id: `${prefix}:date:${item.id}`,
      applicationId: application.id, scheduledDateId: item.id, label: `${application.name} · ${item.label}` })
  }
  return result
}
