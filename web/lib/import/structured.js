import { validSchedule } from '../schedule.js'
import { validateRecordDraft } from '../recordValidation.js'
import { FRIENDLY_DATE_SLOTS } from './fields.js'
import { normalizeFundingApplications } from '../../../shared/funding-applications.js'
import { forImportDocumentChecklist } from '../../../shared/document-workspaces.js'
import { normalizeProductPriorityRatings } from '../../../shared/product-priority-rubric.js'

const unsafe = new Set(['__proto__', 'prototype', 'constructor'])
const localBindings = new Set(['deckSource', 'calendarSource'])

/** Parse bounded JSON cells as data, rejecting unsafe keys and invalid numbers. */
export function parseStructuredCell(value, field) {
  let parsed
  try { parsed = JSON.parse(value) } catch { throw new Error(`${field.label}: enter valid JSON, with double quotes around names and text.`) }
  const walk = (item, depth = 0) => {
    if (depth > 12) throw new Error(`${field.label}: the JSON is nested too deeply.`)
    if (typeof item === 'number' && !Number.isFinite(item)) throw new Error(`${field.label}: numbers must be finite.`)
    if (item && typeof item === 'object') for (const [key, child] of Object.entries(item)) {
      if (unsafe.has(key)) throw new Error(`${field.label}: unsupported property name.`)
      walk(child, depth + 1)
    }
  }
  walk(parsed)
  const shapeMatches = field.shape === 'array' ? Array.isArray(parsed) : parsed && typeof parsed === 'object' && !Array.isArray(parsed)
  if (!shapeMatches) throw new Error(`${field.label}: provide a JSON ${field.shape}.`)
  if (field.maxEntries && Object.keys(parsed).length > field.maxEntries) throw new Error(`${field.label}: use at most ${field.maxEntries} entries.`)
  if (field.shape === 'array' && parsed.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new Error(`${field.label}: each entry must be a JSON object with named fields.`)
  if (field.key === 'customFields') {
    for (const [key, item] of Object.entries(parsed)) {
      if (localBindings.has(key)) { delete parsed[key]; continue }
      if (!key.trim() || new TextEncoder().encode(key).byteLength > 64 || (item !== null && !['string', 'number', 'boolean'].includes(typeof item)) || (typeof item === 'string' && item.length > 10000)) {
        throw new Error('Custom values: use names of at most 64 UTF-8 bytes and text (up to 10,000 characters), numbers, booleans or null.')
      }
    }
  }
  if (field.key === 'milestones') validateMilestones(parsed)
  if (field.key === 'applications') return normalizeFundingApplications(parsed)
  if (field.key === 'documentChecklist') return forImportDocumentChecklist(parsed)
  if (field.key === 'priorityRatings') return normalizeProductPriorityRatings(parsed)
  return parsed
}

/** Keep project milestone names, identities and completion flags explicit. */
function validateMilestones(items) {
  const seen = new Set()
  for (const [index, item] of items.entries()) {
    const label = `Milestone ${index + 1}`
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(key => !['id', 'name', 'dueAt', 'done'].includes(key))) throw new Error(`${label}: use only id, name, dueAt and done.`)
    if (typeof item.name !== 'string' || !item.name.trim() || item.name.length > 255) throw new Error(`${label}: give it a name of at most 255 characters.`)
    if (item.dueAt && !validSchedule(item.dueAt)) throw new Error(`${label}: use a valid ISO date or a timestamp with a time zone.`)
    if (item.done != null && typeof item.done !== 'boolean') throw new Error(`${label}: done must be true or false.`)
    if (item.id != null && (typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(item.id) || seen.has(item.id))) throw new Error(`${label}: use a unique identifier of at most 64 letters, digits, hyphens or underscores.`)
    if (item.id != null) seen.add(item.id)
  }
}

/** Turn friendly spreadsheet columns into the same named dates used by Calendar. */
export function collectNamedDates(record, values, errors) {
  const dates = record.data.scheduledDates ? [...record.data.scheduledDates] : []
  for (let index = 1; index <= FRIENDLY_DATE_SLOTS; index++) {
    const prefix = `date${index}`
    if (!['Label', 'At', 'Category', 'Notes'].some(key => values[prefix + key])) continue
    const label = values[prefix + 'Label'] || ''
    const dueAt = values[prefix + 'At'] || ''
    if (!label || !dueAt) { errors.push(`Named date ${index}: provide both its name and date, or leave all of its columns blank.`); continue }
    const ids = new Set(dates.map(date => date?.id))
    let id = `date-${index}`
    while (ids.has(id)) id += '-csv'
    dates.push({ id, label, dueAt, category: (values[prefix + 'Category'] || 'other').toLowerCase(), notes: values[prefix + 'Notes'] || '', completed: false })
  }
  if (dates.length || record.data.scheduledDates !== undefined) {
    record.data.scheduledDates = dates
    // Validate this structure independently; other JSON columns may still be invalid.
    const dateRecord = { kind: record.kind, name: record.name, data: { scheduledDates: dates } }
    for (const issue of validateRecordDraft(dateRecord).filter(issue => issue.field === 'scheduledDates')) errors.push(issue.message)
  }
}
