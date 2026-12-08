import { ENTITY_FIELDS, fieldsFor } from '../fields.js'
import { supportsScheduledDates } from '../scheduled-dates.js'
import schema from '../../../shared/detail-schema.json' with { type: 'json' }

export const FRIENDLY_DATE_SLOTS = 3
const json = (key, label, shape, maxEntries) => ({ key, label, type: 'json', shape, ...(maxEntries ? { maxEntries } : {}) })

/** Use the editor's exact field declarations, adding its repeatable structures. */
export function importFields(kind) {
  if (!ENTITY_FIELDS[kind]) return []
  const fields = fieldsFor(kind).filter(field => !['member', 'members'].includes(field.type) && field.key !== 'fileId')
  for (const [key, rule] of Object.entries(schema[kind] || {})) {
    if (fields.some(field => field.key === key)) continue
    const type = rule.options ? 'select' : ({ integer: 'number', number: 'number', longtext: 'textarea', boolean: 'checkbox', currency: 'text', month: 'text', 'text-list': 'list' })[rule.type] || rule.type
    fields.push({ key, label: key.replace(/[A-Z]/g, letter => ' ' + letter.toLowerCase()), type, section: 'details',
      ...(rule.min !== undefined ? { min: rule.min, max: rule.max } : {}),
      ...(rule.options ? { options: rule.options } : {}), ...(rule.type === 'integer' ? { step: 1 } : {}) })
  }
  const extra = [json('customFields', 'Custom values (JSON object)', 'object', 80), json('documentChecklist', 'Document checklist (JSON array)', 'array', 100)]
  if (supportsScheduledDates(kind)) {
    extra.push(json('scheduledDates', 'All named dates (JSON array)', 'array', 100))
    for (let index = 1; index <= FRIENDLY_DATE_SLOTS; index++) {
      for (const [suffix, label, type] of [['Label', 'name', 'text'], ['At', 'date / time', 'schedule'], ['Category', 'category', 'select'], ['Notes', 'notes', 'textarea']]) {
        extra.push({ key: `date${index}${suffix}`, label: `Named date ${index} · ${label}`, type,
          ...(suffix === 'Category' ? { options: ['meeting', 'proposal', 'follow-up', 'decision', 'delivery', 'review', 'other'] } : {}),
          helper: true, storesIn: 'scheduledDates' })
      }
    }
  }
  if (kind === 'funding') extra.push(json('deadlines', 'Application phases (JSON array)', 'array', 200), json('applications', 'Funding applications and receipts (JSON array)', 'array', 50), json('partnerNeeds', 'Partner requirements (JSON array)', 'array', 50), json('partnerAssignments', 'Partner links and work plans (JSON array)', 'array', 200))
  if (kind === 'project') extra.push(json('milestones', 'Project milestones (JSON array)', 'array', 200))
  if (kind === 'initiative') extra.push(json('priorityRatings', 'Custom priority answers (JSON object)', 'object', 32))
  if (kind === 'view') extra.push(json('filters', 'Saved filters (JSON object)', 'object'), json('mapBounds', 'Map bounds (JSON object)', 'object'))
  return [...fields, ...extra]
}

/** Recognise the spreadsheet conveniences without treating them as stored fields. */
export function isNamedDateColumn(key) { return /^date[1-3](Label|At|Category|Notes)$/.test(key) }
