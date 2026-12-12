import { importFields } from './fields.js'
import { writeCsv } from './csv.js'

const common = ['kind', 'id', 'name', 'roles', 'status', 'priority', 'tags', 'description']
const location = ['locationName', 'address', 'city', 'country', 'latitude', 'longitude']
const starterFields = {
  organization: ['email', 'phone', 'website', ...location, 'mapIcon', 'mapColor', 'relatedIds', 'date1Label', 'date1At', 'date2Label', 'date2At'],
  person: ['organizationId', 'jobTitle', 'email', 'phone', ...location, 'mapIcon', 'mapColor', 'date1Label', 'date1At'],
  site: ['organizationId', 'personId', 'address', 'city', 'country', 'latitude', 'longitude', 'precision', 'mapIcon', 'mapColor'],
  task: ['relatedId', 'dueAt', 'category'], interaction: ['relatedIds', 'occurredAt', 'channel', 'summary', 'completed'],
  opportunity: ['organizationId', 'stage', 'amount', 'currency', 'probability', 'expectedCloseAt', 'nextStep'],
  project: ['relatedIds', 'startAt', 'endAt', 'deliveryStatus', 'budget', 'currency', 'milestones'],
  agreement: ['organizationId', 'agreementType', 'startAt', 'endAt', 'renewalAt', 'noticeDays'],
  document: ['relatedIds', 'documentType', 'url', 'expiresAt'], relationship: ['sourceId', 'targetId', 'relationshipType', 'rationale'],
  funding: ['fundingType', 'stage', 'amountMin', 'amountMax', 'currency', 'city', 'country', 'latitude', 'longitude', 'deadlineAt', 'deadlineStatus', 'deadlines', 'applications', 'partnerNeeds', 'partnerAssignments', 'documentChecklist', 'sourceUrl', 'relatedIds'],
  initiative: ['initiativeType', 'stage', 'productLine', 'topic', 'offeringType', 'technologies', 'trl', 'targetTrl', 'valueAmount', 'currency', 'revenueProbability', 'revenueHorizon', 'effortDays', 'valueScore', 'easeScore', 'demandScore', 'fitScore', 'confidenceScore', 'startAt', 'endAt', 'dueAt', 'decisionNotes', 'relatedIds', 'date1Label', 'date1At', 'date2Label', 'date2At'],
  feedback: ['screen', 'severity', 'resolved'], view: ['viewType', 'filters', 'mapBounds'],
}

/** Stable fictional source IDs make each required-reference template importable alone. */
function examples(kind) {
  const base = { kind, id: `example-${kind}`, name: `Example ${kind}`, roles: '', status: ['task', 'opportunity', 'feedback'].includes(kind) ? 'open' : 'active', priority: 'normal', tags: 'Import example', description: 'Fictional template. Replace example information before importing.' }
  const org = suffix => ({ kind: 'organization', id: `example-org-${suffix}`, name: `Example organisation ${suffix}`, roles: 'Partner', status: 'active', priority: 'normal', tags: 'Import example', description: 'Fictional supporting organisation; replace or link an existing record.' })
  const extra = []
  const value = {
    organization: { roles: 'Partner', email: 'organisation@example.invalid', website: 'https://example.invalid', city: 'Copenhagen', country: 'Denmark', latitude: 55.6761, longitude: 12.5683, mapIcon: 'research', mapColor: 'blue', date1Label: 'Introduction', date1At: '2027-01-15', date2Label: 'Partnership review', date2At: '2027-02-15' },
    person: { firstName: 'Alex', lastName: 'Example', name: 'Alex Example', email: 'alex@example.invalid', jobTitle: 'Research lead', date1Label: 'Follow-up', date1At: '2027-01-20' },
    site: { organizationId: 'example-org-a', city: 'Copenhagen', country: 'Denmark', latitude: 55.6761, longitude: 12.5683, precision: 'city', locationType: 'Office' },
    task: { dueAt: '2027-01-20', category: 'Research' },
    interaction: { occurredAt: '2027-01-15', channel: 'meeting', summary: 'Example discussion and next step.', completed: true },
    opportunity: { organizationId: 'example-org-a', stage: 'lead', amount: 10000, currency: 'EUR', probability: 20, expectedCloseAt: '2027-03-01', nextStep: 'Validate the customer need.' },
    project: { startAt: '2027-01-15', endAt: '2027-06-30', deliveryStatus: 'planned', milestones: [{ id: 'prototype-review', name: 'Prototype review', dueAt: '2027-03-15', done: false }] },
    agreement: { organizationId: 'example-org-a', agreementType: 'NDA', startAt: '2027-01-15', endAt: '2028-01-15', noticeDays: 30 },
    document: { documentType: 'Link', url: 'https://example.invalid/brief' },
    relationship: { sourceId: 'example-org-a', targetId: 'example-org-b', relationshipType: 'Partner of', influence: 'medium', rationale: 'Fictional collaboration.' },
    funding: { fundingType: 'Grant', stage: 'researching', level: 'call', currency: 'EUR', city: 'Stockholm', country: 'Sweden', latitude: 59.3293, longitude: 18.0686, deadlineStatus: 'provisional', deadlineAt: '2027-03-01', eligibilityStatus: 'unassessed', amountBasis: 'unknown', sourceUrl: 'https://example.invalid/funding', deadlines: [{ id: 'example-outline', name: 'Outline', dueAt: '2027-03-01', dateStatus: 'provisional', done: false }, { id: 'example-full', name: 'Full proposal if invited', dueAt: '2027-05-01', dateStatus: 'provisional', condition: 'Invitation required; fictional dates.', done: false }] },
    initiative: { initiativeType: 'product', stage: 'evaluating', productLine: 'Example product line', topic: 'Workflow management', offeringType: 'hybrid', technologies: 'Document handling; reporting', trl: 3, targetTrl: 6, trlEvidence: 'Fictional proof of concept; replace with actual evidence.', valueAmount: 250000, currency: 'EUR', valueBasis: 'Illustrative revenue scenario, not a forecast.', revenueProbability: 40, revenueHorizon: 'First 12 months after launch', effortDays: 40, developmentCost: 60000, tamAmount: 5000000, tamCurrency: 'EUR', tamBasis: 'Hypothetical annual market size; replace with sourced assumptions.', valueScore: 3, easeScore: 3, demandScore: 2, fitScore: 4, confidenceScore: 2, startAt: '2027-01-15', endAt: '2027-06-30', dueAt: '2027-02-01', decisionNotes: 'Interview potential customers before committing.', date1Label: 'Customer validation', date1At: '2027-02-01', date2Label: 'Prototype review', date2At: '2027-03-15' },
    feedback: { screen: 'General', severity: 'idea', resolved: false },
    view: { viewType: 'map', filters: {} },
  }[kind] || {}
  if (['site', 'opportunity', 'agreement', 'relationship'].includes(kind)) extra.push(org('a'))
  if (kind === 'relationship') extra.push(org('b'))
  if (kind === 'funding') Object.assign(value, {
    partnerNeeds: [{ id: 'research-partner', title: 'Research and validation partner', description: 'Fictional requirement. Verify the actual call before selecting a partner.', tags: ['Research'], minimumCount: 1, required: true, sourceUrl: 'https://example.invalid/funding' }],
    partnerAssignments: [],
    applications: [{ id: 'example-application', name: 'Example 2027 proposal', status: 'draft', currency: 'EUR', requestedAmount: 50000, notes: 'Fictional planned application. No submission, decision or payment has happened.',
      scheduledDates: [{ id: 'proposal-review', label: 'Internal proposal review', dueAt: '2027-02-15', category: 'review', completed: false }], payments: [] }],
    mailAddresses: 'programme@example.invalid', mailDomains: 'example.invalid', mailTrackingEnabled: false, mailIncludeContactAddresses: true,
    documentChecklist: [
      { id: 'guidance', label: 'Call guidance', category: 'background', required: false, workflowState: 'untouched', expectedFileName: 'Call-guidance.pdf', notes: 'Fictional example; replace with the actual call requirements.' },
      { id: 'registration', label: 'Company registration', category: 'supporting', required: true, workflowState: 'untouched', expectedFileName: 'Company-registration.pdf', notes: 'Check the document is current.' },
      { id: 'proposal', label: 'Proposal and budget', category: 'proposal', required: true, workflowState: 'untouched', expectedFileName: 'Proposal-and-budget.pdf', notes: 'Review the final version before submission.' },
    ],
  })
  if (['organization', 'person'].includes(kind)) Object.assign(value, {
    expertiseTags: 'Quality assurance;User research', sectors: 'Services;Education', partnerRoles: 'Research partner;Test partner', operatingCountries: 'Denmark',
    services: 'Fictional capability profile: usability review and document handling.', fundingExperience: 'Unknown; verify actual funded projects and references.',
    capacityNotes: 'Availability has not been confirmed.', capabilityEvidence: 'Example only, not verified evidence.',
  })
  return [{ ...base, ...value }, ...extra]
}

/** Generate a complete kind-specific CSV without invented required-reference placeholders. */
export function importTemplate(kind = 'organization', mode = 'full') {
  const allowed = new Set(importFields(kind).map(field => field.key))
  const requested = mode === 'starter' ? starterFields[kind] || [] : [...allowed]
  const headers = [...new Set([...common, ...requested.filter(key => allowed.has(key) || location.includes(key)), ...(['organization', 'person'].includes(kind) && mode === 'full' ? location : [])])]
  return rowsToCsv(headers, examples(kind))
}

/** Serialize nested fields as quoted JSON and preserve real numbers such as western longitudes. */
function rowsToCsv(headers, rows) {
  return writeCsv([headers, ...rows.map(row => headers.map(key => {
    const value = row[key]
    if (value === undefined || value === null) return ''
    if (Array.isArray(value) || typeof value === 'object') return JSON.stringify(value)
    return value
  }))])
}

/** A single fictional graph demonstrates linked stakeholders, a product, dates, funding and work. */
export function connectedExample() {
  const rows = [
    { kind: 'organization', id: 'guide-org', name: 'Example · Research organisation', roles: 'Partner', email: 'research@example.invalid', city: 'Copenhagen', country: 'Denmark', latitude: 55.6761, longitude: 12.5683, mapIcon: 'research', mapColor: 'blue', date1Label: 'Partnership workshop', date1At: '2027-01-20' },
    { kind: 'person', id: 'guide-person', name: 'Example · Alex Example', organizationId: 'guide-org', jobTitle: 'Research lead', email: 'alex@example.invalid' },
    { ...examples('initiative')[0], id: 'guide-product', name: 'Example · Workflow planning tool', relatedIds: 'guide-org;guide-person' },
    { ...examples('funding')[0], id: 'guide-funding', name: 'Example · Innovation grant', relatedIds: 'guide-product', organizationId: 'guide-org',
      partnerAssignments: [{ id: 'guide-partner', needId: 'research-partner', stakeholderId: 'guide-org', status: 'suggested', role: 'Research and validation',
        matchReason: 'Fictional suggestion; verify capability and the call rules.', workPlan: 'Draft validation approach and agree a human-led partner discussion.', taskIds: ['guide-task'] }] },
    { kind: 'task', id: 'guide-task', name: 'Example · Validate customer demand', relatedId: 'guide-product', dueAt: '2027-01-25', category: 'Research' },
    { kind: 'document', id: 'guide-document', name: 'Example · Product brief', relatedIds: 'guide-product;guide-org', documentType: 'Link', url: 'https://example.invalid/product-brief' },
    { kind: 'relationship', id: 'guide-connection', name: 'Example · Research partnership', sourceId: 'guide-org', targetId: 'guide-product', relationshipType: 'Partner of', rationale: 'Exploratory partnership; no purchase commitment implied.' },
  ].map(row => ({ status: ['task', 'opportunity'].includes(row.kind) ? 'open' : 'active', priority: 'normal', tags: 'Import example', description: 'Fictional linked example. All dates, ratings and financial amounts are illustrative.', ...row }))
  const headers = [...new Set([...common, ...rows.flatMap(row => Object.keys(row))])]
  return rowsToCsv(headers, rows)
}
