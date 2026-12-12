import { isDone, isLocated, references } from './model.js'

/** Filter already-authorised records without treating inactive relationships as deleted. */
export function isLiveRecord(record) {
  return Boolean(record && !record.deletedAt && !['archived', 'cancelled'].includes(record.status))
}

/** A completed, closed or removed task never counts as an open follow-up. */
export function isOpenFollowup(record) {
  return isLiveRecord(record) && record.kind === 'task' && !['closed', 'done'].includes(record.status) && !isDone(record)
}

/** Only current locations with both coordinates establish geographic coverage. */
export function isLiveLocation(record) {
  return isLiveRecord(record) && isLocated(record) && Math.abs(record.data.latitude) <= 90 && Math.abs(record.data.longitude) <= 180
}

/** Index coverage once for charts and directory filters using the same evidence. */
export function stakeholderCoverage(records = []) {
  const sites = new Map(); const followupIds = new Set()
  for (const record of records) {
    if (isLiveLocation(record)) {
      const owner = record.data.organizationId || record.data.personId
      if (owner) {
        if (!sites.has(owner)) sites.set(owner, [])
        sites.get(owner).push(record)
      }
    }
    if (isOpenFollowup(record)) for (const id of references(record)) followupIds.add(id)
  }
  return { sites, followupIds }
}

/** Positive and negative coverage filters are exact complements. */
export function matchesStakeholderCoverage(record, quality, coverage) {
  if (quality === 'located') return coverage.sites.has(record.id)
  if (quality === 'unlocated') return !coverage.sites.has(record.id)
  if (quality === 'has-followup') return coverage.followupIds.has(record.id)
  if (quality === 'no-followup') return !coverage.followupIds.has(record.id)
  return true
}

/** Chart selections narrow existing filters, including another role or quality rule. */
export function matchesStakeholderChartSelection(record, selection, coverage) {
  if (!selection) return true
  if (!isLiveRecord(record)) return false
  const criteria = selection.criteria || {}
  return (!criteria.addressBookKind || record.kind === criteria.addressBookKind)
    && (!criteria.role || record.roles?.includes(criteria.role))
    && matchesStakeholderCoverage(record, criteria.quality, coverage)
}
