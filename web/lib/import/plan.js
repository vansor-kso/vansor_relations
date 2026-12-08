import { ENTITY_FIELDS } from '../fields.js'
import { IMPORT_LIMITS, writeCsv } from './csv.js'

const folded = value => String(value || '').trim().normalize('NFKC').toLowerCase()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Match only same-kind identities, never fuzzy name similarity or a shared website. */
export function duplicateReasons(record, other) {
  if (!record || !other || record.kind !== other.kind) return []
  const reasons = []
  if (record.id && record.id === other.id) reasons.push('same source ID')
  if (folded(record.name) && folded(record.name) === folded(other.name)) reasons.push('same name')
  if (folded(record.data?.email) && folded(record.data.email) === folded(other.data?.email)) reasons.push('same email')
  if (record.kind === 'organization' && folded(record.data?.registrationId) && folded(record.data.registrationId) === folded(other.data?.registrationId)) reasons.push('same registration ID')
  return reasons
}

/** Collect possible duplicates while retaining their row identities for explicit choices. */
export function findDuplicates(sourceRows, existing = []) {
  const index = new Map(); const duplicates = []
  const keys = record => [
    ...(record.id ? [`${record.kind}:id:${record.id}`] : []),
    ...(folded(record.name) ? [`${record.kind}:name:${folded(record.name)}`] : []),
    ...(folded(record.data?.email) ? [`${record.kind}:email:${folded(record.data.email)}`] : []),
    ...(record.kind === 'organization' && folded(record.data?.registrationId) ? [`organization:registration:${folded(record.data.registrationId)}`] : []),
  ]
  const add = entry => { for (const key of keys(entry.record)) { if (!index.has(key)) index.set(key, []); index.get(key).push(entry) } }
  for (const record of existing) if (!record.deletedAt) add({ record, existing: true })
  for (const row of sourceRows) {
    const record = row.records[0]
    if (!record) continue
    const candidates = [...new Set(keys(record).flatMap(key => index.get(key) || []))]
    const matches = candidates.slice(0, 20).map(entry => ({ ...entry, reasons: duplicateReasons(record, entry.record) }))
    if (matches.length) duplicates.push({ key: row.key, line: row.line, name: record.name, matches, matchCount: candidates.length })
    add({ record, rowKey: row.key, line: row.line, existing: false })
  }
  return duplicates
}

/** Produce one immutable create-only batch and map every server index to a source row. */
export function buildImportPlan(sourceRows, existing = [], choices = {}, excluded = {}) {
  const duplicates = findDuplicates(sourceRows, existing)
  const byDuplicate = new Map(duplicates.map(item => [item.key, item]))
  const included = []; const skipped = []; const aliases = new Map(); const blocked = new Set()
  const errors = sourceRows.filter(row => !excluded[row.key]).flatMap(row => row.errors.map(message => ({ key: row.key, line: row.line, message })))
  const originalIds = new Map()
  for (const row of sourceRows) for (const record of row.records) if (record.id) {
    if (!originalIds.has(record.id)) originalIds.set(record.id, row)
  }
  for (const row of sourceRows) {
    const duplicate = byDuplicate.get(row.key)
    if (excluded[row.key]) {
      skipped.push({ ...row, reason: excluded[row.key], status: 'excluded' })
      row.records.forEach(record => blocked.add(record.id)); continue
    }
    if (duplicate && choices[row.key] !== 'create') {
      skipped.push({ ...row, reason: ['Possible duplicate — skipped by the selected import choice.', ...row.errors].join(' | '), status: 'duplicate' })
      const candidates = duplicate.matches.filter(match => match.existing || !excluded[match.rowKey])
      const externalIds = [...new Set(candidates.filter(match => match.existing).map(match => match.record.id))]
      // Exactly one existing match is safe to use as an explicit reference target.
      const target = externalIds.length === 1 ? externalIds[0] : externalIds.length ? null : candidates.find(match => !match.existing)?.record.id
      if (target && target !== row.records[0]?.id) aliases.set(row.records[0].id, target)
      else if (target && externalIds.length === 1) aliases.set(row.records[0].id, { existing: target })
      else if (!target && row.records[0]) blocked.add(row.records[0].id)
      row.records.slice(1).forEach(record => blocked.add(record.id))
      continue
    }
    if (!row.errors.length) included.push(row)
    else row.records.forEach(record => blocked.add(record.id))
  }
  // Inputs may be Vue reactive proxies. JSON records are copied without sharing
  // mutable preview data or asking structuredClone to clone a Proxy object.
  const records = included.flatMap(row => row.records.map(record => JSON.parse(JSON.stringify(record))))
  const origins = included.flatMap(row => row.records.map(() => ({ key: row.key, line: row.line, label: row.label })))
  const selectedIds = new Map()
  records.forEach((record, index) => {
    if (selectedIds.has(record.id)) for (const origin of [origins[index], selectedIds.get(record.id)]) errors.push({ ...origin, message: 'Source IDs must be unique within the selected import records.' })
    else selectedIds.set(record.id, origins[index])
  })
  const active = new Map(records.map(record => [record.id, record]))
  const existingById = new Map(existing.filter(record => !record.deletedAt).map(record => [record.id, record]))
  const resolveAlias = value => {
    const visited = new Set()
    while (aliases.has(value)) {
      if (visited.has(value)) return null
      visited.add(value)
      const next = aliases.get(value)
      if (typeof next === 'object') return { id: next.existing, external: true }
      value = next
    }
    if (blocked.has(value) && !active.has(value)) return null
    return { id: value, external: !active.has(value) }
  }
  const available = [...records, ...existing.filter(record => !record.deletedAt && !active.has(record.id))]
  for (const row of sourceRows) {
    const record = row.records[0]
    if (record && aliases.has(record.id)) {
      const target = resolveAlias(record.id)
      if (target) available.push({ ...record, id: target.id })
    }
  }
  const resolveReference = (value, kinds, source) => {
    const allowed = record => record && (!kinds?.length || kinds.includes(record.kind))
    if (typeof value !== 'string' || !value.trim()) return value
    const input = value.trim()
    if (originalIds.has(input) || active.has(input) || existingById.has(input)) {
      const target = resolveAlias(input)
      if (!target) throw new Error('A linked row was skipped, excluded or has an ambiguous duplicate. Choose Create for that row or link an existing record by ID.')
      const record = target.external ? existingById.get(target.id) : active.get(target.id)
      if (!allowed(record)) throw new Error(`“${input}” must link to ${kinds?.join(' or ') || 'an available record'}.`)
      if (target.id === source.id && !target.external) throw new Error('A record cannot link to itself.')
      return target.id
    }
    const matches = available.filter(record => allowed(record) && record.id !== source.id && (folded(record.name) === folded(input) || (record.data?.email && folded(record.data.email) === folded(input))))
    const unique = [...new Map(matches.map(record => [record.id, record])).values()]
    if (unique.length > 1) throw new Error(`“${input}” matches more than one ${kinds?.join('/') || 'record'}. Use the exact record ID.`)
    if (unique.length === 1) return unique[0].id
    // A paged directory may not contain every accessible ID. The server must
    // authorize and validate an explicit UUID; names are never guessed.
    if (UUID.test(input)) return input
    throw new Error(`No unique ${kinds?.join('/') || 'record'} matches “${input}”. Use an accessible ID or an exact name/email.`)
  }
  records.forEach((record, index) => {
    if (!record.data || typeof record.data !== 'object' || Array.isArray(record.data)) return
    const fields = [...(ENTITY_FIELDS[record.kind] || [])]
    if (!fields.some(field => field.key === 'relatedIds')) fields.push({ key: 'relatedIds', label: 'Related records', type: 'references' })
    for (const field of fields.filter(item => ['reference', 'references'].includes(item.type))) {
      const value = record.data[field.key]
      if (value === undefined || value === null || value === '') continue
      try {
        if (field.type === 'references') {
          if (!Array.isArray(value)) throw new Error('Provide a list of record references.')
          record.data[field.key] = [...new Set(value.map(item => resolveReference(item, field.kinds, record)))]
        } else record.data[field.key] = resolveReference(value, field.kinds, record)
      } catch (error) { errors.push({ ...origins[index], message: `${field.label}: ${error.message}` }) }
    }
    if (record.kind === 'funding') for (const assignment of record.data.partnerAssignments || []) {
      try {
        assignment.stakeholderId = resolveReference(assignment.stakeholderId, ['organization', 'person'], record)
        assignment.taskIds = [...new Set((assignment.taskIds || []).map(id => resolveReference(id, ['task'], record)))]
      } catch (error) { errors.push({ ...origins[index], message: `Partner assignment: ${error.message}` }) }
    }
  })
  const skippedKeys = new Set(skipped.map(row => row.key))
  const activeErrors = errors.filter(error => !skippedKeys.has(error.key))
  const globalErrors = records.length > IMPORT_LIMITS.records ? [`This selection creates ${records.length} records, including linked locations. Split it into batches of no more than 1,000 records.`] : []
  if (new TextEncoder().encode(JSON.stringify(records)).byteLength > IMPORT_LIMITS.bytes) globalErrors.push('The mapped records exceed the server’s 2 MiB batch limit. Split this file into smaller batches or omit oversized notes.')
  return { records, origins, included, skipped, duplicates, errors: activeErrors, globalErrors, sourceCount: sourceRows.length }
}

/** Attribute native validation failures to their original file rows, including generated sites. */
export function serverRowErrors(result, plan) {
  return (result?.rows || []).filter(row => !row.valid).flatMap(row => {
    const origin = plan.origins[row.index]
    return origin ? (row.errors || ['The server rejected this record.']).map(message => ({ ...origin, message: String(message) })) : []
  })
}

/** Download source values with reasons, without activating spreadsheet formulas. */
export function rejectionReport(headers, sourceRows, errors, skipped = []) {
  const reasons = new Map()
  for (const error of errors) reasons.set(error.key, [...(reasons.get(error.key) || []), error.message])
  for (const row of skipped) reasons.set(row.key, [...(reasons.get(row.key) || []), row.reason])
  return writeCsv([
    ['Source line / record', 'Import result', 'Reason', ...headers],
    ...sourceRows.filter(row => reasons.has(row.key)).map(row => [row.line, skipped.find(item => item.key === row.key)?.status || 'rejected', [...new Set(reasons.get(row.key))].join(' | '), ...row.raw]),
  ])
}
