export const VERSION = '0.1.2';
export const KINDS = ['organization', 'person', 'site', 'task', 'interaction', 'opportunity', 'project', 'agreement', 'document', 'relationship', 'view', 'feedback', 'funding', 'initiative'];
export const ROLES = ['Customer', 'Prospect', 'Partner', 'Supplier', 'Investor', 'Shareholder', 'Research', 'Funder', 'Advisor', 'Authority', 'Other'];
export const PRIORITY_WEIGHTS = { valueScore: 25, easeScore: 15, demandScore: 20, fitScore: 30, confidenceScore: 10 };
export const DEFAULT_SETTINGS = { roles: ROLES, staleDays: 60, defaultCurrency: 'EUR', customFields: [], priorityWeights: PRIORITY_WEIGHTS, productPriorityRubric: null, fundingReminders: { enabled: true, daysBefore: 7 }, branding: { companyName: '', logo: null }, language: 'en', mapProvider: 'offline', sampleData: false };
export const REFERENCE_KEYS = ['organizationId', 'personId', 'relatedId', 'sourceId', 'targetId', 'documentId'];

/** Extract canonical record links; owner and assignee IDs are workspace users. */
export function referenceIds(record) {
  const data = record.data || {};
  const partners = record.kind === 'funding' ? (data.partnerAssignments || []).flatMap(item => [item.stakeholderId, ...(item.taskIds || [])]) : [];
  return [...new Set([...REFERENCE_KEYS.map(key => data[key]), ...(Array.isArray(data.relatedIds) ? data.relatedIds : []), ...partners].filter(value => typeof value === 'string' && value))];
}
