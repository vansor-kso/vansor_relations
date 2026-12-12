import { FUNDING_FIELDS, INITIATIVE_FIELDS } from './funding/fields.js'
import { MAP_ICON_OPTIONS, MAP_COLOR_OPTIONS } from './map/icons.js'
/** Typed fields keep forms, detail panels and validation in agreement. */
const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, section: 'details', ...extra })
const essential = { section: 'essentials' }
const connection = { section: 'connections' }
const mailFields = [
  f('mailAddresses', 'Tracked email addresses', 'email-list', { section: 'mail', maxItems: 30 }),
  f('mailDomains', 'Tracked email domains', 'domain-list', { section: 'mail', maxItems: 30 }),
  f('mailTrackingEnabled', 'Show matching emails', 'checkbox', { section: 'mail' }),
  f('mailIncludeContactAddresses', 'Include contact email addresses', 'checkbox', { section: 'mail' }),
]
const markerFields = [
  f('mapIcon', 'Map icon', 'select', { section: 'appearance', options: MAP_ICON_OPTIONS.map(option => option.id) }),
  f('mapColor', 'Map colour', 'select', { section: 'appearance', options: MAP_COLOR_OPTIONS.map(option => option.id) }),
]
const partnerProfileFields = [
  f('expertiseTags', 'Skills & expertise', 'list', { section: 'partner-profile', maxItems: 50, maxLength: 100 }),
  f('sectors', 'Sectors & markets', 'list', { section: 'partner-profile', maxItems: 50, maxLength: 100 }),
  f('partnerRoles', 'Potential partner roles', 'list', { section: 'partner-profile', maxItems: 50, maxLength: 100 }),
  f('operatingCountries', 'Countries of operation', 'list', { section: 'partner-profile', maxItems: 50, maxLength: 100 }),
  ...[['services', 'Capabilities & services'], ['facilities', 'Facilities, equipment & assets'], ['fundingExperience', 'Funding & project experience'], ['capacityNotes', 'Availability & capacity'], ['collaborationInterests', 'Collaboration interests'], ['partnershipConstraints', 'Constraints & requirements'], ['capabilityEvidence', 'Capability evidence & sources']].map(([key, label]) => f(key, label, 'textarea', { section: 'partner-profile' })),
  f('capabilityVerifiedAt', 'Profile last checked', 'date', { section: 'partner-profile' }),
]
export const CURRENCIES = ['EUR', 'DKK', 'SEK', 'NOK', 'GBP', 'USD', 'CAD', 'CHF']
export const ENTITY_FIELDS = {
  funding: FUNDING_FIELDS,
  initiative: INITIATIVE_FIELDS,
  organization: [
    ...markerFields, ...partnerProfileFields,
    f('doNotContact', 'Do not contact', 'checkbox', { section: 'partner-profile', help: 'Agents can draft plans; only a human sends outreach.' }),
    f('industry', 'Industry / market', 'text', essential),
    f('website', 'Website', 'url', essential),
    f('email', 'Main email', 'email', essential),
    f('phone', 'Main phone', 'tel', essential),
    f('organizationType', 'Organisation type', 'select', { options: ['Company', 'University', 'Public authority', 'Nonprofit', 'Investor', 'Association', 'Other'] }),
    f('legalName', 'Legal name'), f('registrationId', 'Registration ID'), f('vatNumber', 'VAT number'),
    f('employeeCount', 'Employees', 'number', { min: 0, max: 1000000000, step: 1 }),
    f('yearFounded', 'Year founded', 'number', { min: 1400, max: 2100, step: 1 }),
    f('annualRevenue', 'Annual revenue', 'number', { min: 0, max: 1000000000000, step: '0.01' }),
    f('revenueCurrency', 'Revenue currency', 'select', { options: CURRENCIES }),
    f('region', 'Region / territory'), f('technologies', 'Technologies', 'list'),
    f('relationshipHealth', 'Relationship health', 'select', { options: ['strong', 'stable', 'needs-attention', 'at-risk'] }),
    f('partnershipFocus', 'Partnership focus'), f('valueProposition', 'Value we bring', 'textarea'),
    f('decisionProcess', 'Buying / decision process', 'textarea'), f('source', 'How we met / source'),
    f('sourceUrl', 'Source / registry link', 'url'), f('verifiedAt', 'Last verified', 'date'),
    f('nextReviewAt', 'Next relationship review', 'date'),
  ],
  person: [
    ...markerFields, ...partnerProfileFields,
    f('jobTitle', 'Job title', 'text', essential),
    f('organizationId', 'Organisation', 'reference', { ...essential, kinds: ['organization'] }),
    f('email', 'Email', 'email', essential), f('phone', 'Phone', 'tel', essential),
    f('firstName', 'First name'), f('lastName', 'Last name'), f('department', 'Department'),
    f('seniority', 'Seniority', 'select', { options: ['Executive', 'Director', 'Manager', 'Specialist', 'Founder', 'Other'] }),
    f('decisionRole', 'Role in decisions', 'select', { options: ['Decision maker', 'Budget owner', 'Champion', 'Technical evaluator', 'Influencer', 'User', 'Other'] }),
    f('mobile', 'Mobile phone', 'tel'), f('secondaryEmail', 'Secondary email', 'email'),
    f('linkedInUrl', 'Professional profile', 'url'), f('assistantName', 'Assistant / coordinator'),
    f('preferredChannel', 'Preferred contact', 'select', { options: ['Email', 'Phone', 'Meeting', 'No preference'] }),
    f('language', 'Language'), f('timezone', 'Time zone'),
    f('contactFrequencyDays', 'Reconnect every (days)', 'number', { min: 1, max: 3650, step: 1 }),
    f('nextReviewAt', 'Next relationship review', 'date'),
    f('doNotContact', 'Do not contact', 'checkbox', { help: 'Shown prominently to colleagues before outreach.' }),
    f('consentNotes', 'Contact preferences / permission notes', 'textarea'),
  ],
  site: [
    ...markerFields,
    f('organizationId', 'Organisation', 'reference', { ...essential, kinds: ['organization'] }),
    f('personId', 'Person (for an individual location)', 'reference', { ...essential, kinds: ['person'] }),
    f('address', 'Business address', 'text', essential), f('city', 'City', 'text', essential),
    f('country', 'Country', 'text', essential), f('postalCode', 'Postal code'), f('state', 'State / province'),
    f('region', 'Region'), f('timezone', 'Time zone'),
    f('latitude', 'Latitude', 'number', { ...essential, min: -90, max: 90, step: 'any' }),
    f('longitude', 'Longitude', 'number', { ...essential, min: -180, max: 180, step: 'any' }),
    f('locationType', 'Location type', 'select', { options: ['Office', 'Headquarters', 'Test site', 'Facility', 'Other'] }),
    f('precision', 'Location precision', 'select', { options: ['exact', 'city', 'region', 'unknown'] }),
    f('accessNotes', 'Access / arrival instructions', 'textarea'), f('visitingHours', 'Visiting hours'),
    f('verifiedAt', 'Last verified', 'date'),
  ],
  task: [
    f('relatedId', 'Related organisation / person / work', 'reference', essential),
    f('dueAt', 'Deadline', 'schedule', { ...essential, help: 'Optional. Add a time when the deadline has a precise cutoff.' }),
    f('assigneeId', 'Primary assignee', 'member', essential),
    f('assigneeIds', 'Additional assignees', 'members', { ...essential, help: 'Choose colleagues working on this task. Deck board membership is managed in Deck.' }),
    f('startAt', 'Planned start', 'schedule'), f('endAt', 'Planned end', 'schedule'),
    f('category', 'Follow-up type', 'select', { options: ['Call', 'Email', 'Meeting', 'Research', 'Proposal', 'Delivery', 'Review', 'Other'] }),
    f('estimatedMinutes', 'Estimated effort (minutes)', 'number', { min: 0, max: 100000, step: 1 }),
    f('outcome', 'Completion outcome', 'textarea'), f('completedAt', 'Completed on', 'schedule'),
  ],
  interaction: [
    f('relatedIds', 'People, organisations and work involved', 'references', essential),
    f('occurredAt', 'Date', 'date', { ...essential, required: true }),
    f('channel', 'Channel', 'select', { ...essential, options: ['meeting', 'call', 'email', 'visit', 'note'] }),
    f('completed', 'Interaction took place', 'checkbox', essential),
    f('summary', 'Summary', 'textarea', essential), f('outcome', 'Outcome', 'textarea'),
    f('nextStep', 'Next step'), f('durationMinutes', 'Duration (minutes)', 'number', { min: 0, max: 100000, step: 1 }),
    f('meetingLocation', 'Meeting location'), f('actionItems', 'Agreed actions', 'textarea'),
  ],
  opportunity: [
    f('organizationId', 'Organisation', 'reference', { ...essential, kinds: ['organization'], required: true }),
    f('stage', 'Stage', 'select', { ...essential, options: ['lead', 'qualified', 'discovery', 'proposal', 'negotiation', 'won', 'lost'] }),
    f('amount', 'Amount', 'number', { ...essential, min: 0, step: '0.01' }),
    f('currency', 'Currency', 'select', { ...essential, options: CURRENCIES }),
    f('probability', 'Probability (%)', 'number', { ...essential, min: 0, max: 100, step: 1 }),
    f('expectedCloseAt', 'Expected close', 'date', essential), f('nextStep', 'Next step', 'text', essential),
    f('productOrService', 'Product / service'), f('leadSource', 'Lead source'),
    f('budgetConfirmed', 'Budget confirmed', 'checkbox'), f('competitors', 'Alternatives / competitors'),
    f('buyingProcess', 'Buying process', 'textarea'), f('closePlan', 'Plan to close', 'textarea'), f('lossReason', 'Loss reason'),
  ],
  project: [
    f('relatedIds', 'Organisations, people and work involved', 'references', essential),
    f('startAt', 'Start date', 'date', essential), f('endAt', 'Delivery date', 'date', essential),
    f('deliveryStatus', 'Delivery status', 'select', { ...essential, options: ['planned', 'on-track', 'at-risk', 'blocked', 'completed'] }),
    f('projectCode', 'Project code'), f('budget', 'Budget', 'number', { min: 0, max: 1000000000000, step: '0.01' }),
    f('currency', 'Budget currency', 'select', { options: CURRENCIES }), f('nextStep', 'Next step'),
  ],
  agreement: [
    f('organizationId', 'Organisation', 'reference', { ...essential, kinds: ['organization'], required: true }),
    f('agreementType', 'Agreement type', 'select', { ...essential, options: ['NDA', 'Customer contract', 'Partnership', 'Supplier contract', 'Grant', 'Shareholder agreement', 'Other'] }),
    f('startAt', 'Start date', 'date', essential), f('endAt', 'End date', 'date', essential),
    f('renewalAt', 'Renewal date', 'date', essential),
    f('noticeDays', 'Notice period (days)', 'number', { ...essential, min: 0, max: 3650, step: 1 }),
    f('autoRenew', 'Automatically renews', 'checkbox', essential), f('agreementNumber', 'Agreement number'),
    f('signedAt', 'Signed on', 'date'), f('amount', 'Value', 'number', { min: 0, step: '0.01' }),
    f('currency', 'Currency', 'select', { options: CURRENCIES }), f('paymentTerms', 'Payment terms'),
    f('obligations', 'Key obligations', 'textarea'), f('cancellationNotes', 'Cancellation instructions', 'textarea'),
    f('documentId', 'Agreement document', 'reference', { ...connection, kinds: ['document'] }),
  ],
  document: [
    f('relatedIds', 'Related organisations, people and work', 'references', essential),
    f('documentType', 'Document type', 'select', { ...essential, options: ['Link', 'Contract', 'NDA', 'Proposal', 'Meeting notes', 'Technical', 'Evidence', 'Other'] }),
    f('url', 'External document URL', 'url', essential),
    f('expiresAt', 'Expiry / review date', 'date', essential), f('version', 'Document version'),
    f('confidentiality', 'Confidentiality', 'select', { options: ['Public', 'Internal', 'Confidential', 'Restricted'] }),
    f('reviewFrequencyDays', 'Review frequency (days)', 'number', { min: 1, max: 3650, step: 1 }),
  ],
  relationship: [
    f('sourceId', 'From', 'reference', { ...essential, required: true }),
    f('targetId', 'To', 'reference', { ...essential, required: true }),
    f('relationshipType', 'Connection type', 'select', { ...essential, options: ['Partner of', 'Works at', 'Parent of', 'Subsidiary of', 'Shareholder of', 'Advises', 'Introduced by', 'Supplies', 'Funds', 'Other'] }),
    f('influence', 'Influence', 'select', { options: ['high', 'medium', 'low'] }),
    f('strength', 'Connection strength', 'select', { options: ['strong', 'established', 'developing', 'weak'] }),
    f('startAt', 'Since', 'date'), f('endAt', 'Until', 'date'), f('rationale', 'Why this connection matters', 'textarea'),
    f('evidenceUrl', 'Evidence / source', 'url'), f('ownershipPercent', 'Ownership (%)', 'number', { min: 0, max: 100, step: '0.01' }),
  ],
  feedback: [
    f('screen', 'Screen', 'select', { ...essential, options: ['Map', 'Directory', 'People', 'Follow-ups', 'Deadlines', 'Activity', 'Pipeline', 'Projects', 'Agreements', 'Documents', 'Reports', 'Settings', 'General'] }),
    f('severity', 'Type', 'select', { ...essential, options: ['idea', 'issue', 'blocker'] }), f('resolved', 'Resolved', 'checkbox'),
  ],
  view: [f('viewType', 'View', 'select', { ...essential, options: ['map', 'directory', 'pipeline', 'stakeholder-mindmap'] }),
    f('relatedIds', 'Starting stakeholders (mindmap)', 'references', { ...connection, kinds: ['organization', 'person'] })],
}

/** Every business record can also hold additional canonical cross-record links. */
export function fieldsFor(kind) {
  const fields = ENTITY_FIELDS[kind] || []
  const links = ['view', 'feedback'].includes(kind) || fields.some(field => field.key === 'relatedIds')
    ? [] : [f('relatedIds', 'Additional connected records', 'references', connection)]
  return [...fields, ...links, ...mailFields]
}
