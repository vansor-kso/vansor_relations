/** Build a small, balanced action queue without treating suggestions as obligations. */
export function overviewAttention({ funding, products, stakeholders, deadlines }, { includeAll = false } = {}) {
  const action = (record, kind, reason, next, priority, date = '') => ({
    id: `${kind}:${record.id}`, recordId: record.id, record, kind,
    title: record.name, reason, action: next, priority, date,
  })
  const overdue = deadlines.overdue.filter(item => item.record.kind === 'task')
    .map(item => action(item.record, 'task', `${Math.abs(item.days)} day${item.days === -1 ? '' : 's'} overdue. Review the saved follow-up.`, 'open', 0, item.date))
  const unassessed = new Set(funding.unassessed.map(record => record.id))
  const nextDates = new Map()
  for (const item of deadlines.upcoming) if (item.record.kind === 'funding' && !nextDates.has(item.recordId)) nextDates.set(item.recordId, item)
  const applications = funding.upcoming.filter(record => record.data.eligibilityStatus !== 'ineligible')
    .filter(record => nextDates.has(record.id) && (nextDates.get(record.id).category !== 'funding' || ['awarded', 'rejected', 'withdrawn', 'closed'].includes(record.data.stage) || unassessed.has(record.id) || record.data.eligibilityStatus !== 'eligible'))
    .map(record => {
      const deadline = nextDates.get(record.id)
      const eligibilityNeeded = record.data.eligibilityStatus !== 'eligible'
      const timing = deadline.days === 0 ? 'Due today' : `Due in ${deadline.days} day${deadline.days === 1 ? '' : 's'}`
      if (deadline.category !== 'funding' || ['awarded', 'rejected', 'withdrawn', 'closed'].includes(record.data.stage)) return action(record, 'funding', `${timing}. Review the remaining funding work: ${deadline.label}.`, 'open', 1, deadline.date)
      return action(record, 'funding', `${timing}. ${eligibilityNeeded ? 'Check whether we can apply before deciding.' : 'Complete the priority assessment before committing time.'}`, eligibilityNeeded ? 'open' : 'assess', 1, deadline.date)
    })
  const productActions = products.ranked.filter(item => !item.inactive && (item.score === null || !item.record.data.decisionNotes?.trim()))
    .map(item => action(item.record, 'initiative', item.score === null ? 'Finish the assessment to compare this with other work.' : 'Add the next decision or action for this product or idea.', item.score === null ? 'assess' : 'open', 2, item.record.data.dueAt || ''))
  const noFollowup = new Set(stakeholders.noFollowup.map(record => record.id))
  const contacts = stakeholders.stale.filter(record => ['critical', 'high'].includes(record.priority) && !record.data.doNotContact && noFollowup.has(record.id))
    .map(record => action(record, 'stakeholder', stakeholders.lastContact[record.id] ? 'Contact is outside the review interval and no follow-up is planned.' : 'No completed external contact is recorded and no follow-up is planned.', 'followup', 3))
  const order = (a, b) => a.priority - b.priority || (a.date || '9999').localeCompare(b.date || '9999') || a.title.localeCompare(b.title)
  const groups = [overdue, applications, productActions, contacts].map(items => items.sort(order))
  const candidates = groups.flatMap((items, index) => items.slice(0, index < 2 ? 2 : 1))
  const chosen = new Map(candidates.map(item => [item.recordId, item]))
  for (const item of groups.flat().sort(order)) {
    if (chosen.size >= 6) break
    if (!chosen.has(item.recordId)) chosen.set(item.recordId, item)
  }
  const firstPage = [...chosen.values()].sort(order).slice(0, 6)
  if (!includeAll) return firstPage
  const remaining = new Map()
  const shown = new Set(firstPage.map(item => item.recordId))
  for (const item of groups.flat().sort(order)) {
    if (!shown.has(item.recordId) && !remaining.has(item.recordId)) remaining.set(item.recordId, item)
  }
  return [...firstPage, ...remaining.values()]
}
