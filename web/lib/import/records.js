import { ENTITY_FIELDS } from '../fields.js'
import { parseTable, IMPORT_LIMITS } from './csv.js'
import { validSchedule } from '../schedule.js'
import { importFields, isNamedDateColumn } from './fields.js'
import { collectNamedDates, parseStructuredCell } from './structured.js'
import { normalizeMailAddresses, normalizeMailDomains } from '../../../shared/mail-rules.js'
import { forImportDocumentChecklist } from '../../../shared/document-workspaces.js'
import { normalizeFundingPartners } from '../../../shared/funding-partners.js'

export const IMPORT_KINDS = Object.keys(ENTITY_FIELDS)
const COMMON = ['id', 'kind', 'name', 'roles', 'status', 'priority', 'tags', 'description']
const LOCATION = ['locationName', 'locationType', 'precision', 'address', 'city', 'country', 'region', 'latitude', 'longitude']
const PROTECTED = new Set(['workspaceid', 'ownerid', 'ownername', 'alloweduserids', 'revision', 'createdat', 'updatedat', 'deletedat', 'assigneeid', 'assigneeids', 'assigneename', 'visibility'])
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const LOCAL_BINDING_KEYS = ['deckSource', 'calendarSource']
const LONG_TEXT = new Set(['description', 'summary', 'outcome', 'consentNotes', 'nextStep'])
const normalized = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\s_.\-/]+/g, '')
const aliases = {
  id: ['sourceid', 'externalid', 'recordid'], kind: ['recordtype', 'recordkind', 'entitytype'],
  name: ['fullname', 'displayname', 'contactname', 'title'], roles: ['role', 'relationshiproles', 'customertype'],
  tags: ['tag', 'labels', 'categories'], priority: ['importance', 'importancelevel'], description: ['notes', 'note', 'details', 'about'],
  email: ['emailaddress', 'mainemail', 'contactemail'], phone: ['telephone', 'phonenumber', 'mobile', 'mainphone'],
  website: ['websiteurl', 'web', 'homepage'], firstName: ['firstname', 'givenname'], lastName: ['lastname', 'surname', 'familyname'],
  organizationId: ['organisationid', 'companyid', 'organization', 'organisation', 'company', 'companyname', 'organizationname', 'organisationname', 'fundingorganisation'],
  personId: ['contactid', 'contact', 'person', 'personname', 'personemail'], address: ['street', 'streetaddress', 'businessaddress', 'addressline1'],
  city: ['town', 'municipality'], country: ['countryname'], latitude: ['lat'], longitude: ['lon', 'lng', 'long'],
  jobTitle: ['position', 'job', 'jobrole'], registrationId: ['companynumber', 'registrationnumber', 'businessid', 'cvr', 'cvrnumber'],
  vatNumber: ['vat', 'vatid'], dueAt: ['duedate', 'deadline'], occurredAt: ['interactiondate'], expectedCloseAt: ['expectedclose', 'closedate'],
  startAt: ['startdate'], endAt: ['enddate'], renewalAt: ['renewaldate'], verifiedAt: ['lastverified'], expiresAt: ['expirydate'],
  deadlineAt: ['deadline', 'applicationdeadline', 'fundingdeadline'], fundingType: ['instrument', 'fundingtype'], amountMax: ['maximumgrant', 'maxfunding'], eligibilityArea: ['eligiblecountries', 'eligibilityarea'],
  trl: ['technologymaturity', 'technologyreadinesslevel', 'currenttrl'], targetTrl: ['targettechnologyreadinesslevel'],
  offeringType: ['hardwareorsoftware', 'productformat'], valueAmount: ['revenuepotential', 'potentialrevenue'],
  revenueProbability: ['revenueprobabilitypercent'], tamAmount: ['tam', 'totaladdressablemarket'],
  relatedIds: ['connections', 'partners'], mapIcon: ['icon', 'markericon'], mapColor: ['iconcolor', 'iconcolour', 'markercolor', 'markercolour'],
  applications: ['fundingapplications', 'applicationsjson'], partnerNeeds: ['partnerneedsjson'], partnerAssignments: ['partnerassignmentsjson'], mailAddresses: ['trackedemails', 'emailaddresses'], mailDomains: ['trackedemaildomains', 'emaildomains'],
  documentChecklist: ['documentrequirements', 'documentchecklistjson'],
  ...Object.fromEntries([1, 2, 3].flatMap(index => [
    [`date${index}Label`, [`deadline${index}title`, `deadline${index}name`, `date${index}name`]],
    [`date${index}At`, [`deadline${index}date`, `date${index}date`]],
    [`date${index}Category`, [`deadline${index}category`]], [`date${index}Notes`, [`deadline${index}notes`]],
  ])),
}
const kindAliases = { organisation: 'organization', company: 'organization', contact: 'person', people: 'person', location: 'site', office: 'site', followup: 'task', deal: 'opportunity', contract: 'agreement', savedview: 'view', product: 'initiative', idea: 'initiative', theme: 'initiative' }

/** Use canonical kind names while accepting familiar spreadsheet terminology. */
export function canonicalKind(value) { const key = normalized(value); return kindAliases[key] || key }

/** All editable import targets; member assignment and permission columns are excluded. */
export function mappingTargets(kind = 'organization', mixed = false) {
  const fields = mixed ? IMPORT_KINDS.flatMap(importFields) : importFields(kind)
  const targets = COMMON.map(key => ({ key, label: ({ id: 'Source ID (links inside this file)', kind: 'Record kind', name: 'Name', roles: 'Relationship roles', description: 'Notes / description' })[key] || key[0].toUpperCase() + key.slice(1) }))
  for (const field of fields) if (!['member', 'members'].includes(field.type) && !targets.some(target => target.key === field.key)) targets.push({ ...field, label: mixed && field.key === 'organizationId' ? 'Linked organisation' : field.label })
  if (mixed || ['organization', 'person'].includes(kind)) for (const key of LOCATION) if (!targets.some(target => target.key === key)) targets.push({ key, label: `Location · ${key.replace(/[A-Z]/g, letter => ' ' + letter.toLowerCase())}` })
  return targets
}

/** Suggest case-insensitive aliases; unfamiliar columns remain visible custom values. */
export function suggestMapping(headers, kind = 'organization', mixed = false, settings = {}) {
  const targets = mappingTargets(kind, mixed)
  return headers.map(header => {
    const key = normalized(header)
    if (PROTECTED.has(key)) return { target: 'ignore', customKey: header, protected: true }
    if (kind === 'organization' && !mixed && ['company', 'companyname', 'organisation', 'organization', 'organisationname', 'organizationname', 'customername'].includes(key)) return { target: 'name', customKey: header }
    const target = targets.find(item => item.key.toLowerCase() === header.trim().toLowerCase())
      || targets.find(item => (aliases[item.key] || []).includes(key))
      || targets.find(item => normalized(item.key) === key || normalized(item.label) === key)
    const custom = (settings.customFields || []).find(item => normalized(item.key) === key || normalized(item.label) === key)
    return { target: target?.key || 'custom', customKey: custom?.key || header }
  })
}

/** Check mapping once so collisions cannot silently overwrite a column's information. */
export function mappingProblems(mappings, kind) {
  const problems = []; const seen = new Set()
  for (const mapping of mappings) {
    if (mapping.target === 'ignore') continue
    const target = mapping.target === 'custom' ? `custom:${mapping.customKey?.trim()}` : mapping.target
    if (seen.has(target)) problems.push(`More than one column maps to ${target.replace('custom:', 'custom value ')}. Choose one or keep the other as a separate custom value.`)
    seen.add(target)
    if (mapping.target === 'custom' && (!mapping.customKey?.trim() || new TextEncoder().encode(mapping.customKey.trim()).byteLength > 64 || UNSAFE_KEYS.has(mapping.customKey.trim()))) problems.push('Custom-value names must be nonempty, safe text of at most 64 UTF-8 bytes.')
  }
  if (!seen.has('name') && !(kind === 'person' && (seen.has('firstName') || seen.has('lastName')))) problems.push('Map a name column before continuing. For people, first and last names can form the name.')
  return [...new Set(problems)]
}

/** Defaults contain business data only; the server supplies ownership and authority. */
function emptyRecord(kind) {
  const data = { description: '' }
  if (kind === 'site') Object.assign(data, { latitude: null, longitude: null, precision: 'unknown', locationType: 'Office' })
  if (kind === 'opportunity') Object.assign(data, { stage: 'lead' })
  if (kind === 'interaction') Object.assign(data, { channel: 'meeting', completed: true, relatedIds: [] })
  if (['document', 'project'].includes(kind)) data.relatedIds = []
  if (kind === 'project') data.milestones = []
  if (kind === 'relationship') Object.assign(data, { relationshipType: 'Partner of', influence: 'medium' })
  return { kind, name: '', roles: kind === 'organization' ? ['Prospect'] : [], status: ['task', 'opportunity', 'feedback'].includes(kind) ? 'open' : 'active', priority: 'normal', tags: [], visibility: 'workspace', allowedUserIds: [], data }
}

/** Parse explicit typed values without guessing dates or silently coercing text to zero. */
function typedValue(value, field) {
  if (!['text', 'textarea'].includes(field.type)) value = value.trim()
  if (field.type === 'json') return parseStructuredCell(value, field)
  if (field.type === 'number') {
    if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(value)) throw new Error(`${field.label}: enter a number without currency symbols or thousands separators.`)
    const number = Number(value.replace(',', '.'))
    if (!Number.isFinite(number) || (field.min !== undefined && number < field.min) || (field.max !== undefined && number > field.max) || (field.step === 1 && !Number.isInteger(number))) throw new Error(`${field.label}: the number is outside the permitted range${field.step === 1 ? ' or is not a whole number' : ''}.`)
    return number
  }
  if (['list', 'references'].includes(field.type)) return value.split(/[;|]/).map(item => item.trim()).filter(Boolean)
  if (['email-list', 'domain-list'].includes(field.type)) {
    const values = value.split(/[;|,]/).map(item => item.trim()).filter(Boolean)
      // CSV exporters protect @domain shorthand with an apostrophe; DNS names cannot contain it.
      .map(item => field.type === 'domain-list' ? item.replace(/^'(?=@)/, '') : item)
    return field.type === 'email-list' ? normalizeMailAddresses(values) : normalizeMailDomains(values)
  }
  if (field.type === 'checkbox' || field.type === 'boolean') {
    if (/^(true|yes|y|1)$/i.test(value)) return true
    if (/^(false|no|n|0)$/i.test(value)) return false
    throw new Error(`${field.label}: use true/false, yes/no or 1/0.`)
  }
  if (field.type === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !validSchedule(value)) throw new Error(`${field.label}: use a valid ISO date such as 2027-01-15.`)
  }
  if (field.type === 'schedule' && !validSchedule(value)) throw new Error(`${field.label}: use YYYY-MM-DD or an ISO timestamp with an explicit time zone, such as 2027-01-15T10:00:00+01:00.`)
  if (field.type === 'select') {
    const option = (field.options || []).find(item => item.toLowerCase() === value.toLowerCase())
    if (!option) throw new Error(`${field.label}: choose ${(field.options || []).join(', ')}.`)
    return option
  }
  return value
}

/** Convert each CSV source row into a record and, where needed, a linked location. */
export function csvSourceRows(table, mappings, defaultKind = 'organization', settings = {}) {
  return table.rows.map((source, index) => {
    const errors = [...source.errors]; const values = {}; const custom = {}
    mappings.forEach((mapping, column) => {
      const raw = source.cells[column] || ''
      const value = mapping.target === 'custom' || LONG_TEXT.has(mapping.target) ? raw : raw.trim()
      if (!raw.trim() || mapping.target === 'ignore') return
      if (mapping.target === 'custom') { if (mapping.customKey?.trim() && !UNSAFE_KEYS.has(mapping.customKey.trim())) custom[mapping.customKey.trim()] = value }
      else values[mapping.target] = value
    })
    const originalKind = normalized(values.kind || defaultKind)
    const kind = canonicalKind(originalKind)
    const record = emptyRecord(kind); record.id = values.id || globalThis.crypto.randomUUID()
    if (!IMPORT_KINDS.includes(kind)) errors.push(`Unknown record kind “${values.kind}”. Choose a supported kind.`)
    for (const key of ['name', 'status', 'priority']) if (values[key]) record[key] = values[key]
    record.status = record.status.toLowerCase(); record.priority = record.priority.toLowerCase()
    record.name ||= kind === 'person' ? [values.firstName, values.lastName].filter(Boolean).join(' ') : ''
    if (!record.name) errors.push('Name is required.')
    for (const key of ['roles', 'tags']) if (values[key]) record[key] = [...new Set(values[key].split(/[;|]/).map(item => item.trim()).filter(Boolean))]
    if (values.description) record.data.description = values.description
    if (kind === 'opportunity') record.data.currency = settings.defaultCurrency || 'EUR'
    if (kind === 'initiative' && ['product', 'idea', 'theme'].includes(originalKind) && !values.initiativeType) record.data.initiativeType = originalKind
    const fields = importFields(kind)
    for (const [key, value] of Object.entries(values)) {
      if (COMMON.includes(key) || (LOCATION.includes(key) && ['organization', 'person'].includes(kind) && !fields.some(field => field.key === key))) continue
      const field = fields.find(item => item.key === key)
      if (!field) { errors.push(`“${key}” does not apply to ${kind}. Map it to a custom value or ignore that column.`); continue }
      if (isNamedDateColumn(key)) continue
      try { record.data[key] = typedValue(value, field) } catch (error) { errors.push(error.message) }
    }
    collectNamedDates(record, values, errors)
    if (kind === 'funding' && (record.data.partnerNeeds !== undefined || record.data.partnerAssignments !== undefined)) {
      try { Object.assign(record.data, normalizeFundingPartners(record.data)) }
      catch (error) { errors.push(`${error.field}: ${error.message}`) }
    }
    // Deck and Calendar identities are local to the exporting Nextcloud instance.
    for (const key of LOCAL_BINDING_KEYS) delete custom[key]
    for (const definition of settings.customFields || []) if (custom[definition.key] !== undefined) {
      try { custom[definition.key] = typedValue(custom[definition.key], { ...definition, label: definition.label || definition.key, type: definition.type === 'boolean' ? 'checkbox' : definition.type }) }
      catch (error) { errors.push(error.message) }
    }
    const storedCustom = record.data.customFields || {}
    for (const [key, value] of Object.entries(custom)) {
      if (Object.hasOwn(storedCustom, key)) errors.push(`Custom value “${key}” is provided both in customFields and a separate column. Keep one source for this value.`)
      else storedCustom[key] = value
    }
    if (Object.keys(storedCustom).length) record.data.customFields = storedCustom
    const records = [record]
    if (['organization', 'person'].includes(kind) && ['address', 'city', 'country', 'latitude', 'longitude'].some(key => values[key])) {
      const site = emptyRecord('site'); site.id = globalThis.crypto.randomUUID()
      site.name = values.locationName || `${record.name} · ${values.city || values.country || 'Location'}`
      site.roles = [...record.roles]; site.tags = [...record.tags]
      site.data[kind === 'organization' ? 'organizationId' : 'personId'] = record.id
      for (const key of LOCATION.filter(key => key !== 'locationName')) if (values[key]) {
        const field = ENTITY_FIELDS.site.find(item => item.key === key)
        try { site.data[key] = typedValue(values[key], field) } catch (error) { errors.push(error.message) }
      }
      records.push(site)
    }
    return { key: source.key || `row-${index}`, line: source.line, raw: source.cells, label: record.name || `Row ${source.line}`, records, errors: [...new Set(errors)] }
  })
}

/** Sanitize transfer records without changing the source IDs that connect their graph. */
export function jsonSourceRows(value) {
  const records = Array.isArray(value) ? value : value?.records
  if (!Array.isArray(records) || !records.length) throw new Error('JSON must contain a nonempty records array, or an object with a records array.')
  if (records.length > IMPORT_LIMITS.records) throw new Error('Each import supports up to 1,000 records. Split this file into smaller batches.')
  return records.map((input, index) => {
    const source = { key: `row-${index}`, line: index + 1, raw: [JSON.stringify(input)], label: input?.name || `Record ${index + 1}`, records: [], errors: [] }
    if (!input || typeof input !== 'object' || Array.isArray(input)) { source.errors.push('Each JSON record must be an object.'); return source }
    const checkValues = (value, depth = 0) => {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Numeric values must be finite. Check oversized exponent values in this JSON record.')
      if (depth > 32) throw new Error('JSON record data is nested too deeply.')
      if (value && typeof value === 'object') for (const child of Object.values(value)) checkValues(child, depth + 1)
    }
    try { checkValues(input) } catch (error) { source.errors.push(error.message); return source }
    const record = Object.fromEntries(['id', 'kind', 'name', 'roles', 'status', 'priority', 'tags', 'data'].filter(key => input[key] !== undefined).map(key => [key, structuredClone(input[key])]))
    if (record.id === undefined || record.id === null || record.id === '') record.id = globalThis.crypto.randomUUID()
    else if (typeof record.id !== 'string' || !record.id.trim() || new TextEncoder().encode(record.id).byteLength > 64) source.errors.push('An optional source ID must be nonempty text of at most 64 UTF-8 bytes.')
    record.visibility = input.visibility === 'restricted' ? 'restricted' : 'workspace'; record.allowedUserIds = []
    if (record.data && typeof record.data === 'object' && !Array.isArray(record.data)) {
      delete record.data.assigneeId; delete record.data.assigneeIds; delete record.data.assigneeName
      if (record.kind === 'funding' && (record.data.partnerNeeds !== undefined || record.data.partnerAssignments !== undefined)) {
        try { Object.assign(record.data, normalizeFundingPartners(record.data)) }
        catch (error) { source.errors.push(`${error.field}: ${error.message}`) }
      }
      if (Object.hasOwn(record.data, 'documentChecklist')) {
        try { record.data.documentChecklist = forImportDocumentChecklist(record.data.documentChecklist) }
        catch (error) { source.errors.push(`${error.field || 'documentChecklist'}: ${error.message}`) }
      }
      const custom = record.data.customFields
      if (custom && typeof custom === 'object' && !Array.isArray(custom)) for (const key of LOCAL_BINDING_KEYS) delete custom[key]
    }
    source.records = [record]
    return source
  })
}

/** Backwards-compatible strict convenience parser used by existing callers/tests. */
export function parseCsvRecords(text, options = {}) {
  const table = parseTable(text, options.delimiter || 'auto')
  const kind = options.kind || 'organization'
  const mappings = suggestMapping(table.headers, kind, table.headers.some(header => ['kind', 'recordtype', 'entitytype'].includes(normalized(header))))
  const problems = mappingProblems(mappings, kind)
  if (problems.length) throw new Error(problems[0])
  const rows = csvSourceRows(table, mappings, kind)
  const invalid = rows.find(row => row.errors.length)
  if (invalid) throw new Error(invalid.errors[0])
  return rows.flatMap(row => row.records)
}
