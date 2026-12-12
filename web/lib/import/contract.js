import { KINDS, VERSION } from '../../../shared/constants.js'
import { KIND_LABELS } from '../model.js'
import { IMPORT_LIMITS, writeCsv } from './csv.js'
import { importFields } from './fields.js'
import { fundingApplicationContract } from './funding-contract.js'
import { documentChecklistContract } from './document-contract.js'
import { partnerNeedsContract, partnerAssignmentsContract } from './partner-contract.js'
import { defaultProductPriorityRubric, resolveProductPriorityRubric } from '../../../shared/product-priority-rubric.js'

const common = [
  { key: 'kind', label: 'Record kind', type: 'select', options: KINDS, required: true },
  { key: 'id', label: 'Source ID', type: 'text', maxBytes: 64, help: 'Unique within the file. References use this ID; the server creates new IDs. This is not an update key.' },
  { key: 'name', label: 'Name', type: 'text', required: true, maxLength: 255 },
  { key: 'roles', label: 'Relationship roles', type: 'list', help: 'Semicolon-separated labels, such as Customer;Partner.' },
  { key: 'status', label: 'Record status', type: 'text', help: 'Usually active; open for tasks/opportunities/feedback. This differs from a product or funding stage.' },
  { key: 'priority', label: 'Importance', type: 'select', options: ['critical', 'high', 'normal', 'low'] },
  { key: 'tags', label: 'Tags', type: 'list' },
  { key: 'description', label: 'Description / notes', type: 'textarea' },
]
const location = [
  { key: 'locationName', type: 'text' }, { key: 'address', type: 'text' }, { key: 'city', type: 'text' },
  { key: 'country', type: 'text' }, { key: 'region', type: 'text' },
  { key: 'latitude', type: 'number', min: -90, max: 90 }, { key: 'longitude', type: 'number', min: -180, max: 180 },
  { key: 'precision', type: 'select', options: ['exact', 'city', 'region', 'unknown'] },
  { key: 'locationType', type: 'select', options: ['Office', 'Headquarters', 'Test site', 'Facility', 'Other'] },
]

/** Export the live field declarations, so agent instructions track the installed app. */
export function importContract(settings = {}) {
  return {
    format: 'vansor-relations-import/v1', appVersion: VERSION, encoding: 'UTF-8', acceptedFiles: ['csv', 'tsv', 'json'],
    delimiters: [',', ';', '\t'], limits: IMPORT_LIMITS, behaviour: 'create-only-with-preview',
    customFieldDefinitions: (settings.customFields || []).map(field => Object.fromEntries(['key', 'label', 'type', 'required', 'kinds', 'options'].filter(key => field[key] !== undefined).map(key => [key, structuredClone(field[key])]))),
    productScoring: {
      settingsKey: 'productPriorityRubric', factoryDefaults: defaultProductPriorityRubric(), current: resolveProductPriorityRubric(settings.productPriorityRubric, settings.priorityWeights),
      inheritsLegacyWeights: settings.productPriorityRubric == null,
      formula: 'Sum (rating / 5 * weight) for enabled criteria with positive weight; unknown answers produce a range.',
      note: 'This section describes scoring, not record-import fields. Download a fresh contract from the installed workspace or read its settings before supplying custom answers. Packaged templates use factory defaults. Importing answers does not change the rubric.',
    },
    destinations: { map: ['organization', 'person', 'site'], stakeholders: ['organization', 'person', 'relationship'], funding: ['funding'], products: ['initiative'], work: ['task', 'interaction', 'opportunity', 'project', 'agreement', 'document'], overview: 'Computed from canonical records; do not import a separate overview.', gantt: 'Computed from the planning dates and phases on canonical records.' },
    rules: [
      'Leave unknown optional cells blank. Zero and false are actual values, not missing information.',
      'CSV and TSV use one record per row, with the canonical kind column. Product/idea/theme are initiativeType values on initiative records.',
      'Use numeric values without currency symbols or thousands separators. Store the currency in its own ISO-code column.',
      'Use YYYY-MM-DD for dates. Schedule fields also accept ISO timestamps with Z or an explicit numeric time-zone offset. Never guess a deadline.',
      'Reference fields accept a source ID in this file, an accessible server ID, or an exact unique name/email. Multiple references use semicolons or pipes.',
      'For mixed-kind files, leave irrelevant columns blank in each row. Unknown columns remain visible custom values in mapping.',
      'Imported IDs connect a batch; the server remaps them. Duplicate matching is visible, defaults to skip, and does not update existing records.',
      'Organisation/person address columns create separate linked locations. Both coordinates are needed. No geocoder is called.',
      'Owners, permission grants, user assignment IDs and Deck/Calendar bindings are not transferred. Select real users and destinations in the app after importing.',
      'Dates use the existing Calendar integration when enabled and writable. CSV does not embed credentials or grant access to Calendars or Deck.',
      'Funding applications use the applications JSON column, including explicit decisions, amounts, receipts and independent named dates. Advertised programme amounts are not application or receipt totals.',
      'Funding partnerNeeds defines sourced requirements; partnerAssignments links those needs to existing organisation/person records and canonical taskIds. Keep stable nested IDs. Suggestions and shortlist entries are not confirmed commitments. Agents never send emails; outreach stays with a human.',
      'Product built-in ratings retain valueScore/easeScore/demandScore/fitScore/confidenceScore. Custom answers use the priorityRatings JSON object with stable custom_ keys from the current product rubric. Never invent calculated score or rank fields.',
      'documentChecklist is a JSON array on every record kind. Preserve stable requirement IDs, labels, categories, required flags, workflowState, exact expected filenames and notes. Preparation states (untouched/underway/done/blocked) survive imports without establishing file presence or review. Files IDs and reviewedFiles are cleared on import; Files roots and folder bindings are never transferred.',
      'mailAddresses and mailDomains use semicolon, pipe or comma-separated values (quote a comma-delimited CSV cell). Matching rules do not import Mail accounts, authorise mailbox access or send messages.',
    ],
    structuredFields: {
      applications: fundingApplicationContract,
      partnerNeeds: partnerNeedsContract,
      partnerAssignments: partnerAssignmentsContract,
      documentChecklist: documentChecklistContract,
      scheduledDates: { type: 'array', maxItems: 100, kinds: ['organization', 'person', 'opportunity', 'project', 'agreement', 'document', 'funding', 'initiative'], item: { required: ['label', 'dueAt'], properties: { id: 'Optional unique [A-Za-z0-9_-]{1,64}', label: 'Text, at most 180 characters', dueAt: 'ISO date or zoned ISO timestamp', category: ['meeting', 'proposal', 'follow-up', 'decision', 'delivery', 'review', 'other'], notes: 'Optional text, at most 4000 characters', completed: 'Boolean; false by default' } } },
      deadlines: { type: 'array', maxItems: 200, kinds: ['funding'], item: { required: ['name'], properties: { id: 'Optional unique [A-Za-z0-9_-]{1,64}', name: 'Text, at most 255 characters', dueAt: 'Optional YYYY-MM-DD', dateStatus: ['confirmed', 'provisional', 'planned', 'window', 'rolling', 'awaiting', 'portal', 'unknown'], dateText: 'Original date wording', time: 'Optional HH:mm; requires a dueAt and timezone', timezone: 'IANA time zone, for example Europe/Stockholm', condition: 'Conditions for this phase', sourceUrl: 'http/https URL', sourceReference: 'Source reference', done: 'Boolean' } }, rules: ['A confirmed phase requires a date.', 'A dated phase needs confirmed, provisional, planned or window certainty.', 'Keep unknown/rolling dates as text; do not invent a date.'] },
      milestones: { type: 'array', maxItems: 200, kinds: ['project'], item: { required: ['name'], properties: { id: 'Optional unique [A-Za-z0-9_-]{1,64}', name: 'Text, at most 255 characters', dueAt: 'Optional ISO date or zoned timestamp', done: 'Boolean' } } },
      customFields: { type: 'object', maxProperties: 80, key: 'Nonempty name, at most 64 UTF-8 bytes', value: 'Text (up to 10000 characters), number, boolean or null. Registered custom-field rules still apply.' },
      priorityRatings: { type: 'object', maxProperties: 32, kinds: ['initiative'], key: 'Stable custom_[A-Za-z0-9][A-Za-z0-9_-]{0,55} identifier from productPriorityRubric', value: 'Whole number 0–5, or null for unknown. Retired criterion answers can be retained without affecting current scores.' },
      mapBounds: { type: 'object', kinds: ['view'], properties: { south: 'Latitude', west: 'Longitude', north: 'Latitude', east: 'Longitude' } },
    },
    kinds: Object.fromEntries(KINDS.map(kind => [kind, { label: KIND_LABELS[kind] || kind, fields: [
      ...common.map(field => ({ ...field, ...(field.key === 'kind' ? { options: [kind] } : {}) })),
      ...importFields(kind),
      ...(['organization', 'person'].includes(kind) ? location.filter(field => !importFields(kind).some(item => item.key === field.key)).map(field => ({ ...field, label: `Linked location · ${field.key}`, createsLinkedLocation: true })) : []),
    ] }])),
  }
}

/** A spreadsheet-friendly dictionary accompanies the JSON contract. */
export function fieldDictionaryCsv(settings = {}) {
  const contract = importContract(settings)
  const rows = [['Record kind', 'Column', 'Label', 'Type', 'Required', 'Allowed values', 'Minimum', 'Maximum', 'Notes']]
  for (const [kind, entry] of Object.entries(contract.kinds)) for (const field of entry.fields) {
    rows.push([kind, field.key, field.label || field.key, field.type, field.required ? 'yes' : 'no', (field.options || []).join(';'), field.min ?? '', field.max ?? '', [field.help, field.helper ? `Convenience column; stored in ${field.storesIn}` : '', field.createsLinkedLocation ? 'Creates a linked location' : '', field.shape ? `JSON ${field.shape}; ${field.maxEntries || 'bounded'} entries` : ''].filter(Boolean).join(' · ')])
  }
  for (const field of contract.customFieldDefinitions) for (const kind of (field.kinds?.length ? field.kinds : KINDS)) {
    rows.push([kind, `customFields.${field.key}`, field.label || field.key, field.type, field.required ? 'yes' : 'no', (field.options || []).join(';'), '', '', `Put the ${field.key} key inside the customFields JSON object, or map a separate column as this custom value.`])
  }
  return writeCsv(rows)
}

/** A concise instruction file can be given directly to an analyst or coding agent. */
export function agentInstructions() {
  return `# Prepare a Workspace import\n\nUse the supplied import-contract.json and a CSV template from the installed app (${VERSION}). Return a CSV UTF-8 file; an Excel workbook must first be saved as CSV UTF-8.\n\n1. Use one canonical record per row. Set kind (organization/person/site/funding/initiative/task/etc.), name and a unique short source id. Products, ideas and themes use kind=initiative and initiativeType=product/idea/theme.\n2. Use exact column names from the contract. In mixed files, leave other kinds' fields empty. Fill only information supported by a source or clearly labelled as an estimate. Leave unknown amounts, ratings, TRL and dates blank.\n3. Link rows using their source id. relatedIds accepts semicolon-separated source IDs. Links provide context and do not establish customer commitment. Use customerEvidence for that evidence.\n4. Provide numeric latitude and longitude together. Provide currency separately from money. TRL is a whole number 1–9; priority answers are whole numbers 0–5, and an unanswered score stays blank. Explain TAM, revenue horizon and probability assumptions. Read the current productPriorityRubric before filling custom criteria: built-in answers retain their original score columns, while custom answers use the priorityRatings JSON object with stable custom_ keys and 0–5 integers or null. Importing answers does not configure the rubric; packaged templates may not include current workspace customization.\n5. For several dates, use date1Label/date1At, date2Label/date2At and date3Label/date3At. Optional Category and Notes companions are available. For more dates, use a quoted scheduledDates JSON array. Application phases use deadlines JSON on funding; actual submissions, explicit decisions, awards, receipts and their independent named dates use applications JSON. Preserve unknown amounts as null and keep separate currencies separate. Project milestones use milestones JSON. Do not copy a primary deadline into named dates unless two events are intended.\n6. Use YYYY-MM-DD for dates; precise schedule times require Z or a numeric time-zone offset. Preserve uncertain funding dates with dateStatus and dateText, not an invented cutoff.\n7. Use safe http/https links and record evidence/source references. Put extra text, numbers or booleans in customFields JSON or visibly named custom columns. No passwords, API keys, owner IDs, permission grants, user assignments or integration bindings.\n8. Add document requirements using documentChecklist JSON: stable id, label, category (supporting/background/proposal), required, workflowState (untouched/underway/done/blocked), exact expectedFileName and notes. All record kinds support up to 100 requirements. workflowState is declared preparation progress, with untouched as the default. Done is not file review or submission. The app independently checks actual Files presence and records review against its current version. Leave fileIds and reviewedFiles empty. Imports clear them, and no Files root or folder binding is transferred. A checklist import does not create folders or upload documents.\n9. Check the file against the contract. CSV/TSV supports at most 128 columns, 1000 source rows, 1000 resulting records including generated locations and 2 MiB per batch. Each CSV cell is limited to 50,000 characters, and each record data payload remains limited to 128 KiB after normalization. Split large document instructions into files, not oversized checklist notes.\n\nFor funding partners, create partnerNeeds JSON early using stable IDs, sourced role/capability/country requirements and minimum counts. Link an organisation/person with partnerAssignments JSON: needId, stakeholderId, status (suggested by default), matchReason and evidence. Detailed workPlan/deliverables and budgetAmount/currency/effortDays are optional; leave unknown amounts null. Link real taskIds for due dates, user assignments and Deck/Calendar work. Existing stakeholder profiles can include expertiseTags, sectors, partnerRoles and operatingCountries as semicolon-separated lists, plus services, facilities, fundingExperience, capacityNotes, collaborationInterests, partnershipConstraints, capabilityEvidence and capabilityVerifiedAt. Assess all accessible evidence even when tags differ. Exact tag matches are suggestions, not eligibility or commitments. Agents may prepare drafts, but must never send emails; human users perform outreach and submission.\n\nThe user opens Import, reviews mapped columns, validates with Nextcloud and confirms. Import creates new records. Duplicate rows default to skip; existing records are never overwritten. Source IDs connect this batch and are remapped by the server, so they are not persistent upsert keys. For a full-fidelity transfer, use the JSON record export, not the directory CSV export.\n\nMap, overview, Gantt, priorities and mindmap are views of these records; they do not have separate data copies. Named dates participate in Calendar only through the configured integration. Mail match rules use mailAddresses/mailDomains lists and mailTrackingEnabled/mailIncludeContactAddresses booleans. Separate multiple addresses or exact domains with semicolons, pipes or commas; quote comma-containing CSV cells. No Mail account IDs or credentials are transferred. Users and Mail/Deck/Calendar destinations are selected after import.\n`
}
