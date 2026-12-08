import { fieldsFor } from './fields.js'
import { validSchedule } from './schedule.js'
import { supportsScheduledDates, SCHEDULED_DATE_CATEGORIES } from './scheduled-dates.js'
import { normalizeFundingPartners } from '../../shared/funding-partners.js'
import { normalizeFundingApplications } from '../../shared/funding-applications.js'
import { normalizeMailAddresses, normalizeMailDomains } from '../../shared/mail-rules.js'
import { normalizeDocumentChecklist } from '../../shared/document-workspaces.js'
import { normalizeProductPriorityRatings } from '../../shared/product-priority-rubric.js'

/** Validate every progressive section before saving; the server remains authoritative. */
export function validateRecordDraft(record, customDefinitions = []) {
  const problems = []
  const data = record.data || {}
  const add = (field, message, section = 'essentials') => problems.push({ field, message, section })
  if (!record.name?.trim()) add('name', 'Enter a name or title.')
  if ((record.name || '').length > 255) add('name', 'Keep the name within 255 characters.')

  for (const field of fieldsFor(record.kind)) {
    const value = data[field.key]
    if (isBlank(value)) {
      if (field.required) add(field.key, `${field.label} is required.`, field.section)
      continue
    }
    if (field.type === 'number' && (!Number.isFinite(value)
      || (field.min !== undefined && value < field.min)
      || (field.max !== undefined && value > field.max)
      || (field.step === 1 && !Number.isInteger(value)))) {
      add(field.key, `Check ${field.label.toLowerCase()}${field.min !== undefined ? ` (minimum ${field.min})` : ''}${field.max !== undefined ? ` (maximum ${field.max})` : ''}.`, field.section)
    }
    if (field.type === 'list' && (!Array.isArray(value) || value.length > (field.maxItems || 100) || value.some(item => typeof item !== 'string' || !item.trim() || item.length > (field.maxLength || 100) || item.includes('\0')))) add(field.key, `Use a list of nonempty text labels for ${field.label.toLowerCase()}.`, field.section)
    if (field.type === 'email' && !validEmail(value)) add(field.key, `Check ${field.label.toLowerCase()}.`, field.section)
    if (['email-list', 'domain-list'].includes(field.type)) {
      try { (field.type === 'email-list' ? normalizeMailAddresses : normalizeMailDomains)(value) }
      catch (error) { add(field.key, error.message, 'mail') }
    }
    if (field.type === 'url' && !validUrl(value)) add(field.key, `${field.label} needs a complete http or https address.`, field.section)
    if (field.type === 'date' && !validDate(value)) add(field.key, `${field.label} needs a real calendar date.`, field.section)
    if (field.type === 'schedule' && !validSchedule(value)) add(field.key, `${field.label} needs a valid date and time.`, field.section)
    if (['mapIcon', 'mapColor', 'offeringType'].includes(field.key) && !field.options?.includes(value)) add(field.key, `Choose a supported ${field.label.toLowerCase()}.`, field.section)
  }

  for (const field of customDefinitions) {
    if (field.kinds?.length && !field.kinds.includes(record.kind)) continue
    const value = data.customFields?.[field.key]
    const label = field.label || field.key
    if (isBlank(value)) {
      if (field.required) add(field.key, `${label} is required.`, 'details')
      continue
    }
    let valid = typeof value === 'string'
    if (field.type === 'number') valid = Number.isFinite(value)
    if (field.type === 'boolean') valid = typeof value === 'boolean'
    if (field.type === 'select') valid = field.options?.includes(value)
    if (field.type === 'email') valid = validEmail(value)
    if (field.type === 'url') valid = validUrl(value)
    if (field.type === 'date') valid = validDate(value)
    if (!valid) add(field.key, `Check ${label.toLowerCase()} (${field.type || 'text'}).`, 'details')
  }

  if (record.kind === 'feedback' && !data.description?.trim()) add('description', 'Describe the change or issue.', 'details')
  if (record.kind === 'site') {
    if (Number(Boolean(data.organizationId)) + Number(Boolean(data.personId)) !== 1) add('organizationId', 'Link this location to one organisation or one person.')
    if ((data.latitude == null) !== (data.longitude == null)) add('latitude', 'Enter both latitude and longitude, or leave both empty.')
  }
  if (record.kind === 'relationship' && data.sourceId && data.sourceId === data.targetId) add('targetId', 'Choose two different records for the connection.')
  if (data.startAt && data.endAt && Date.parse(data.endAt) < Date.parse(data.startAt)) add('endAt', 'The end date must be on or after the start date.')
  if (record.kind === 'initiative') {
    if (data.priorityRatings !== undefined) {
      try { normalizeProductPriorityRatings(data.priorityRatings) }
      catch (error) { add('priorityRatings', error.message) }
    }
    if ((Number.isFinite(data.valueAmount) || Number.isFinite(data.developmentCost)) && !data.currency?.trim()) add('currency', 'Choose a currency for the financial estimates.')
    if (Number.isFinite(data.tamAmount) && !data.tamCurrency?.trim()) add('tamCurrency', 'Choose a currency for the market-size estimate.', 'details')
    for (const key of ['currency', 'tamCurrency']) if (!isBlank(data[key]) && !/^[A-Z]{3}$/.test(data[key])) add(key, 'Use a three-letter uppercase currency code, such as EUR.', key === 'currency' ? 'essentials' : 'details')
    if (Number.isInteger(data.trl) && Number.isInteger(data.targetTrl) && data.targetTrl < data.trl) add('targetTrl', 'Target TRL must be at least the current TRL.', 'details')
  }
  if (record.kind === 'project' && data.milestones?.some(item => !item.name?.trim())) add('milestones', 'Give every milestone a name.', 'details')
  if (data.documentChecklist !== undefined) {
    try { normalizeDocumentChecklist(data.documentChecklist) }
    catch (error) { add(error.field || 'documentChecklist', error.message, 'details') }
  }
  if (data.scheduledDates !== undefined) {
    const dates = data.scheduledDates
    const issue = message => add('scheduledDates', message, 'dates')
    if (!supportsScheduledDates(record.kind) || !Array.isArray(dates) || dates.length > 100) issue('Add up to 100 named dates to a supported record.')
    else {
      const seen = new Set()
      for (const [index, date] of dates.entries()) {
        const label = `Date ${index + 1}`
        if (!date || typeof date !== 'object' || Array.isArray(date) || Object.keys(date).some(key => !['id', 'label', 'dueAt', 'category', 'notes', 'completed'].includes(key))) { issue(`${label} contains unsupported fields.`); continue }
        if (typeof date.label !== 'string' || !date.label.trim() || date.label.length > 180 || date.label.includes('\0')) issue(`${label} needs a name of at most 180 characters.`)
        if (!validSchedule(date.dueAt)) issue(`${label} needs a valid date, with an explicit time zone for a precise time.`)
        if (date.id != null && (typeof date.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(date.id) || seen.has(date.id))) issue(`${label} has an invalid or repeated identifier.`)
        if (date.id != null) seen.add(date.id)
        if (date.category != null && !SCHEDULED_DATE_CATEGORIES.includes(date.category)) issue(`${label} needs a valid category.`)
        if (date.notes != null && (typeof date.notes !== 'string' || date.notes.length > 4000 || date.notes.includes('\0'))) issue(`${label} notes must be text of at most 4,000 characters.`)
        if (date.completed != null && typeof date.completed !== 'boolean') issue(`${label} completion must be true or false.`)
      }
    }
  }
  if (record.kind === 'funding') {
    if (data.partnerNeeds !== undefined || data.partnerAssignments !== undefined) {
      try { normalizeFundingPartners(data) }
      catch (error) { add(error.field || 'partnerNeeds', error.message, 'partners') }
    }
    if (data.applications !== undefined) {
      try { normalizeFundingApplications(data.applications) }
      catch (error) { add(error.field || 'applications', error.message, 'applications') }
    }
    if ((data.latitude == null) !== (data.longitude == null)) add('latitude', 'Enter both map coordinates, or leave both unknown.', 'details')
    if (Number.isFinite(data.amountMin) && Number.isFinite(data.amountMax) && data.amountMin > data.amountMax) add('amountMax', 'The maximum amount must be at least the minimum.')
    if (data.deadlines?.some(phase => !phase.name?.trim() || (phase.dueAt && !validDate(phase.dueAt)) || (phase.dateStatus === 'confirmed' && !phase.dueAt))) add('deadlines', 'Each phase needs a name, and a confirmed phase needs a real date.')
    if (!data.deadlines?.length && data.deadlineStatus === 'confirmed' && !data.deadlineAt) add('deadlineAt', 'Add the confirmed deadline date.')
  }
  return problems
}

/** False and zero are valid answers; only absent or empty values are blank. */
function isBlank(value) {
  return value == null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && !value.length)
}
function validEmail(value) { return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) }

/** Web links cannot contain credentials or executable protocols. */
function validUrl(value) {
  try {
    const url = new URL(value)
    return typeof value === 'string' && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch { return false }
}

/** Require an actual calendar date, including month lengths and leap years. */
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}
