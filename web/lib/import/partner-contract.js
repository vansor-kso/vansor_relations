/** Portable consortium structures; record references are remapped by the normal import preview. */
export const partnerNeedsContract = {
  type: 'array', maxItems: 50, kinds: ['funding'],
  item: { required: ['title'], properties: {
    id: 'Optional unique [A-Za-z0-9_-]{1,64}; supply it when an assignment references the need',
    title: 'Required text, at most 180 characters', description: 'Optional text, at most 4000 characters',
    tags: 'Array of up to 30 nonempty text labels, each at most 100 characters',
    organizationTypes: 'Array of up to 30 organisation-type requirements, each at most 100 characters',
    countries: 'Array of up to 30 required countries/regions, each at most 100 characters',
    minimumCount: 'Whole number 1–100; default 1', required: 'Boolean; default true', sourceUrl: 'Optional safe http/https link, at most 2048 characters',
  } },
  rules: ['Keep the original call wording and evidence. Tags only suggest possible partners; they do not prove eligibility.', 'Legacy partnerRequirements text remains supported and is not converted or discarded.'],
}
export const partnerAssignmentsContract = {
  type: 'array', maxItems: 200, kinds: ['funding'],
  item: { required: ['needId', 'stakeholderId'], properties: {
    id: 'Optional unique [A-Za-z0-9_-]{1,64}', needId: 'Stable ID from this record’s partnerNeeds array',
    stakeholderId: 'Existing accessible organisation/person ID, or source ID from this import',
    status: ['suggested', 'shortlisted', 'confirmed', 'declined'], role: 'Optional text, at most 180 characters',
    matchReason: 'Optional text, at most 8000 characters', evidence: 'Optional text, at most 8000 characters',
    workPlan: 'Optional text, at most 8000 characters', deliverables: 'Optional text, at most 8000 characters',
    budgetAmount: 'Number 0–1000000000000, or null for unknown', currency: 'Uppercase three-letter code, required when a budget amount is supplied',
    effortDays: 'Number 0–100000, or null for unknown', taskIds: 'Array of up to 100 accessible task IDs or task source IDs from this import', notes: 'Optional text, at most 8000 characters',
  } },
  rules: ['Status defaults to suggested. Explicit evidence and human confirmation are needed for a confirmed partner; a tag match alone is insufficient.', 'Each (needId, stakeholderId) pair is unique. One stakeholder can have separate assignments to several needs.', 'Dates and user assignments belong on the linked task records, which feed Work, Gantt, Deck and Calendar through configured connections.', 'Agents may draft outreach and work plans, but must never send email. A human performs outreach and submission.'],
}
