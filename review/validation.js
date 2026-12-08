import { normalizeMindmapViewData } from '../shared/mindmap-views.js';
import { forImportDocumentChecklist, reconcileDocumentChecklist } from '../shared/document-workspaces.js';
import { ApiError, requireThat } from './errors.js';
import { KINDS, referenceIds } from '../shared/constants.js';
import { extractDetailedFields } from './detailed-fields.js';
import { validateCustomFields } from './custom-fields.js';
import { validatePlanningFields } from './planning-fields.js';
import { validSchedule } from '../web/lib/schedule.js';
import { supportsScheduledDates, SCHEDULED_DATE_CATEGORIES } from '../web/lib/scheduled-dates.js';

const priorities = new Set(['critical', 'high', 'normal', 'low']);
const dates = ['dueAt', 'completedAt', 'occurredAt', 'expectedCloseAt', 'startAt', 'endAt', 'renewalAt', 'expiresAt', 'verifiedAt'];
const fieldsByKind = {
  organization: ['industry', 'website', 'email', 'phone', 'legalName', 'registrationId', 'vatNumber', 'region', 'technologies', 'sourceUrl', 'verifiedAt'],
  person: ['firstName', 'lastName', 'jobTitle', 'organizationId', 'email', 'phone', 'preferredChannel', 'language', 'timezone', 'consentNotes'],
  site: ['organizationId', 'personId', 'address', 'city', 'country', 'region', 'latitude', 'longitude', 'locationType', 'precision', 'verifiedAt'],
  task: ['relatedId', 'dueAt', 'startAt', 'endAt', 'completedAt', 'assigneeId', 'assigneeIds', 'assigneeName'],
  interaction: ['occurredAt', 'channel', 'completed', 'summary', 'outcome', 'nextStep'],
  opportunity: ['organizationId', 'stage', 'amount', 'currency', 'probability', 'expectedCloseAt', 'nextStep', 'lossReason'],
  project: ['startAt', 'endAt', 'milestones'],
  agreement: ['organizationId', 'agreementType', 'startAt', 'endAt', 'noticeDays', 'renewalAt', 'amount', 'currency', 'documentId'],
  document: ['fileId', 'url', 'documentType', 'expiresAt'],
  relationship: ['sourceId', 'targetId', 'relationshipType', 'startAt', 'endAt', 'influence'],
  view: ['filters', 'mapBounds', 'viewType'],
  feedback: ['screen', 'severity', 'resolved'],
  funding: ['organizationId', 'deadlines', 'applications', 'partnerNeeds', 'partnerAssignments'],
  initiative: ['relatedId', 'priorityRatings'],
};

/** Validate a small list of user-facing labels without accepting arbitrary objects. */
function labels(value, field, maximum = 50, length = 120) {
  if (value === undefined || value === null) return [];
  requireThat(Array.isArray(value) && value.length <= maximum, 422, 'validation', `${field} must be a list of at most ${maximum} items.`);
  requireThat(value.every(item => typeof item === 'string' && item.trim().length > 0 && item.length <= length && !item.includes('\0')), 422, 'validation', `${field} contains an invalid value.`);
  return [...new Set(value.map(item => item.trim()))];
}

/** Validate URLs as references only. The review never fetches a supplied URL. */
function validateUrl(value, label) {
  if (!value) return;
  let url;
  try { url = new URL(value); } catch { throw new ApiError(422, 'validation', `${label} must be a complete http or https URL.`); }
  requireThat(['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && value.length <= 2048, 422, 'validation', `${label} must be a safe http or https URL without credentials.`);
}

/** Produce the canonical editable record fields, rejecting malformed input. */
export function validateRecord(input, context, previous = null, importing = false) {
  requireThat(input && typeof input === 'object' && !Array.isArray(input), 422, 'validation', 'A record object is required.');
  const kind = input.kind;
  requireThat(KINDS.includes(kind), 422, 'validation', 'Choose a supported record type.');
  requireThat(!previous || kind === previous.kind, 422, 'immutable_kind', 'A record type cannot be changed after creation.');
  requireThat(typeof input.name === 'string' && input.name.trim().length > 0 && input.name.trim().length <= 255, 422, 'validation', 'Name is required and must be at most 255 characters.');
  const data = input.data ?? {};
  requireThat(data && typeof data === 'object' && !Array.isArray(data), 422, 'validation', 'Record details must be an object.');
  const serializedData = JSON.stringify(data, (_key, value) => {
    requireThat(typeof value !== 'number' || Number.isFinite(value), 422, 'validation', 'Record numbers must be finite; leave unknown amounts null.');
    return value;
  });
  requireThat(new TextEncoder().encode(serializedData).length <= 131072, 422, 'validation', 'Record details exceed the 128 KiB limit.');
  const cleanData = JSON.parse(serializedData);
  const detailedFields = extractDetailedFields(kind, cleanData);
  if (importing && detailedFields.documentChecklist !== undefined) {
    detailedFields.documentChecklist = forImportDocumentChecklist(detailedFields.documentChecklist);
  }
  if (detailedFields.documentChecklist !== undefined) {
    detailedFields.documentChecklist = reconcileDocumentChecklist(detailedFields.documentChecklist, previous?.data?.documentChecklist ?? []);
  }
  const allowedFields = new Set(['description', 'relatedIds', 'customFields', ...fieldsByKind[kind]]);
  if (supportsScheduledDates(kind)) allowedFields.add('scheduledDates');
  requireThat(Object.keys(cleanData).every(key => allowedFields.has(key)), 422, 'validation', 'Use custom fields for additional information. Locations belong in separate location records.');
  cleanData.description ??= '';
  if (cleanData.scheduledDates !== undefined) cleanData.scheduledDates = normalizeScheduledDates(cleanData.scheduledDates);
  requireThat(!Object.keys(cleanData).some(key => ['__proto__', 'constructor', 'prototype'].includes(key)), 422, 'validation', 'Invalid detail field.');
  if (cleanData.customFields !== undefined) requireThat(cleanData.customFields && typeof cleanData.customFields === 'object' && !Array.isArray(cleanData.customFields), 422, 'validation', 'Custom fields must be an object.');
  if (importing && cleanData.customFields) {
    // Transfer business data, but never reactivate another server's integration identities.
    delete cleanData.customFields.deckSource;
    delete cleanData.customFields.calendarSource;
  }
  if (cleanData.customFields) requireThat(Object.entries(cleanData.customFields).length <= 80 && Object.entries(cleanData.customFields).every(([key, value]) => key.length <= 64 && (value === null || ['string', 'number', 'boolean'].includes(typeof value)) && (typeof value !== 'string' || value.length <= 10000)), 422, 'validation', 'Custom fields accept at most 80 text, number or boolean values.');
  if (cleanData.technologies !== undefined) cleanData.technologies = labels(cleanData.technologies, 'Technologies', 100, 100);
  // File IDs are local to one Nextcloud server and must never silently link to another file after transfer.
  if (importing && kind === 'document' && cleanData.fileId) {
    cleanData.customFields = { ...(cleanData.customFields || {}), sourceNextcloudFileId: cleanData.fileId };
    cleanData.fileId = null;
  }
  if (importing && kind === 'task') {
    delete cleanData.assigneeId;
    delete cleanData.assigneeIds;
    delete cleanData.assigneeName;
  }
  for (const key of ['website', 'url', 'sourceUrl']) validateUrl(cleanData[key], key);
  for (const key of ['email', 'phone', 'industry', 'legalName', 'registrationId', 'vatNumber', 'region', 'city', 'country', 'address', 'jobTitle', 'firstName', 'lastName']) {
    if (cleanData[key] !== undefined && cleanData[key] !== null) requireThat(typeof cleanData[key] === 'string' && cleanData[key].length <= 2048, 422, 'validation', `${key} must be text of at most 2048 characters.`);
  }
  if (cleanData.email) requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanData.email), 422, 'validation', 'Enter a valid email address.');
  for (const key of dates) {
    if (cleanData[key]) requireThat(validSchedule(cleanData[key]), 422, 'validation', `${key} must be a real ISO date or a timestamp with an explicit time zone.`);
    if (cleanData[key]) requireThat(new Date(cleanData[key].slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) === cleanData[key].slice(0, 10), 422, 'validation', `${key} must be a real calendar date.`);
  }
  if (cleanData.startAt && cleanData.endAt) requireThat(Date.parse(cleanData.endAt) >= Date.parse(cleanData.startAt), 422, 'validation', 'The end date must be on or after the start date.');
  for (const key of ['amount', 'probability', 'noticeDays']) {
    if (cleanData[key] !== undefined && cleanData[key] !== null && cleanData[key] !== '') {
      requireThat(typeof cleanData[key] === 'number' && Number.isFinite(cleanData[key]) && cleanData[key] >= 0, 422, 'validation', `${key} must be a non-negative number.`);
      if (key === 'probability') requireThat(cleanData[key] <= 100, 422, 'validation', 'Probability must be between 0 and 100.');
      if (key === 'amount') requireThat(cleanData[key] <= 1000000000000, 422, 'validation', 'Amount exceeds the supported range.');
      if (key === 'noticeDays') requireThat(Number.isInteger(cleanData[key]) && cleanData[key] <= 3650, 422, 'validation', 'Notice days must be a whole number between 0 and 3650.');
    }
  }
  if (cleanData.currency) requireThat(/^[A-Z]{3}$/.test(cleanData.currency), 422, 'validation', 'Currency must have a three-letter ISO code.');
  if (cleanData.relatedIds !== undefined) cleanData.relatedIds = labels(cleanData.relatedIds, 'Related records', 100);
  for (const key of ['organizationId', 'personId', 'relatedId', 'sourceId', 'targetId', 'documentId', 'assigneeId']) {
    if (cleanData[key] !== undefined && cleanData[key] !== null) requireThat(typeof cleanData[key] === 'string' && cleanData[key].length <= 128, 422, 'validation', `${key} must be a record or user ID.`);
  }
  if (kind === 'site') {
    requireThat(Boolean(cleanData.organizationId) !== Boolean(cleanData.personId), 422, 'validation', 'A location must belong to exactly one organisation or person.');
    const lat = cleanData.latitude, lng = cleanData.longitude;
    const empty = value => value === null || value === undefined || value === '';
    requireThat(empty(lat) === empty(lng), 422, 'validation', 'Provide both latitude and longitude, or leave both blank.');
    if (!empty(lat)) {
      requireThat(typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90, 422, 'validation', 'Latitude must be between -90 and 90.');
      requireThat(typeof lng === 'number' && Number.isFinite(lng) && lng >= -180 && lng <= 180, 422, 'validation', 'Longitude must be between -180 and 180.');
    } else { cleanData.latitude = null; cleanData.longitude = null; }
    cleanData.precision ||= empty(lat) ? 'unknown' : 'city';
    requireThat(['exact', 'city', 'region', 'unknown'].includes(cleanData.precision), 422, 'validation', 'Choose the location accuracy.');
  }
  if (kind === 'relationship') {
    requireThat(cleanData.sourceId && cleanData.targetId && cleanData.sourceId !== cleanData.targetId, 422, 'validation', 'A relationship needs two different records.');
  }
  if (kind === 'interaction') {
    cleanData.channel ??= 'note';
    requireThat(['meeting', 'call', 'email', 'visit', 'note'].includes(cleanData.channel), 422, 'validation', 'Choose an interaction channel.');
    if (cleanData.completed !== undefined) requireThat(typeof cleanData.completed === 'boolean', 422, 'validation', 'Interaction completion must be true or false.');
    cleanData.completed = cleanData.channel !== 'note' && (cleanData.completed ?? true);
    cleanData.occurredAt ||= new Date().toISOString();
  }
  if (kind === 'opportunity') cleanData.stage ||= 'lead';
  if (kind === 'opportunity' && cleanData.stage) requireThat(['lead', 'qualified', 'discovery', 'proposal', 'negotiation', 'won', 'lost'].includes(cleanData.stage), 422, 'validation', 'Choose a valid opportunity stage.');
  if (cleanData.fileId !== null && cleanData.fileId !== undefined) requireThat(Number.isInteger(cleanData.fileId) && cleanData.fileId > 0, 422, 'validation', 'A Nextcloud file ID must be a positive whole number.');
  if (kind === 'relationship' && cleanData.influence) requireThat(['high', 'medium', 'low'].includes(cleanData.influence), 422, 'validation', 'Choose high, medium or low influence.');
  if (kind === 'feedback') {
    if (cleanData.severity) requireThat(['idea', 'issue', 'blocker'].includes(cleanData.severity), 422, 'validation', 'Choose a feedback severity.');
    if (cleanData.resolved !== undefined) requireThat(typeof cleanData.resolved === 'boolean', 422, 'validation', 'Resolution must be true or false.');
  }
  if (kind === 'view') {
    if (cleanData.viewType === 'stakeholder-mindmap') {
      try { Object.assign(cleanData, normalizeMindmapViewData(cleanData)); }
      catch (error) { throw new ApiError(422, 'validation', error.message, { field: error.field }); }
    }
    if (cleanData.viewType) requireThat(['map', 'directory', 'pipeline', 'stakeholder-mindmap'].includes(cleanData.viewType), 422, 'validation', 'Choose a saved view type.');
    if (cleanData.filters !== undefined) requireThat(cleanData.filters && typeof cleanData.filters === 'object' && !Array.isArray(cleanData.filters), 422, 'validation', 'Saved filters must be an object.');
    if (cleanData.mapBounds) {
      let bounds = cleanData.mapBounds;
      if (Array.isArray(bounds) && bounds.length === 4) bounds = { west: bounds[0], south: bounds[1], east: bounds[2], north: bounds[3] };
      requireThat(['south', 'west', 'north', 'east'].every(key => typeof bounds[key] === 'number' && Number.isFinite(bounds[key]) && Math.abs(bounds[key]) <= (['south', 'north'].includes(key) ? 90 : 10000)) && bounds.south <= bounds.north && bounds.west < bounds.east, 422, 'validation', 'Saved map bounds must define a valid viewport.');
      cleanData.mapBounds = bounds;
    }
  }
  if (kind === 'project' && cleanData.milestones !== undefined) requireThat(Array.isArray(cleanData.milestones) && cleanData.milestones.length <= 200 && cleanData.milestones.every(item => item && typeof item.name === 'string' && item.name.trim() && item.name.length <= 255 && (item.done === undefined || typeof item.done === 'boolean') && (!item.dueAt || Number.isFinite(Date.parse(item.dueAt)))), 422, 'validation', 'Provide up to 200 named milestones with valid dates and completion flags.');
  if (kind === 'project' && cleanData.milestones) {
    const seen = new Set();
    for (const milestone of cleanData.milestones) {
      milestone.id ??= crypto.randomUUID();
      requireThat(typeof milestone.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(milestone.id) && !seen.has(milestone.id), 422, 'validation', 'Milestone identifiers must be unique within the project.');
      seen.add(milestone.id);
    }
  }
  Object.assign(cleanData, detailedFields);
  validatePlanningFields(kind, cleanData);
  requireThat(new TextEncoder().encode(JSON.stringify(cleanData)).length <= 131072, 422, 'validation', 'Record details exceed the 128 KiB limit after normalization.');
  const status = input.status || (['task', 'opportunity', 'feedback'].includes(kind) ? 'open' : 'active');
  requireThat(typeof status === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(status), 422, 'validation', 'Status must be a short lowercase label.');
  if (kind === 'task' && ['done', 'completed'].includes(status)) cleanData.completedAt ||= new Date().toISOString();
  else if (kind === 'task') cleanData.completedAt = null;
  const priority = input.priority || 'normal';
  requireThat(priorities.has(priority), 422, 'validation', 'Choose a valid priority.');
  const ownerId = importing ? context.user.id : (input.ownerId || context.user.id);
  const owner = context.members.find(member => member.userId === ownerId);
  requireThat(owner, 422, 'validation', 'The record owner must be a workspace member.');
  const visibility = importing ? (input.visibility === 'restricted' ? 'restricted' : 'workspace') : (input.visibility || 'workspace');
  requireThat(['workspace', 'restricted'].includes(visibility), 422, 'validation', 'Choose workspace or restricted visibility.');
  const allowedUserIds = importing ? [] : labels(input.allowedUserIds, 'Allowed users', 250, 64).sort();
  requireThat(allowedUserIds.every(id => context.members.some(member => member.userId === id)), 422, 'validation', 'Only workspace members may be granted access.');
  if (cleanData.assigneeId) requireThat(context.members.some(member => member.userId === cleanData.assigneeId), 422, 'validation', 'Task assignee must be a workspace member.');
  if (cleanData.assigneeIds !== undefined) {
    cleanData.assigneeIds = labels(cleanData.assigneeIds, 'Task assignees', 250, 64);
    requireThat(cleanData.assigneeIds.every(id => context.members.some(member => member.userId === id)), 422, 'validation', 'Task assignees must belong to this workspace.');
  }
  const record = { kind, name: input.name.trim(), roles: labels(input.roles, 'Roles', 40, 80), status, priority, ownerId, ownerName: owner.displayName, visibility, allowedUserIds, tags: labels(input.tags, 'Tags', 80, 100), data: cleanData };
  validateCustomFields(record, context.settings);
  requireThat(!previous || !referenceIds(record).includes(previous.id), 422, 'validation', 'A record cannot reference itself.');
  return record;
}

/** Preserve row identities so reordering or renaming never creates another Calendar event. */
function normalizeScheduledDates(value) {
  requireThat(Array.isArray(value) && value.length <= 100, 422, 'validation', 'Dates must be a list with no more than 100 entries.');
  const seen = new Set();
  return value.map(date => {
    const keys = ['id', 'label', 'dueAt', 'category', 'notes', 'completed'];
    requireThat(date && typeof date === 'object' && !Array.isArray(date) && Object.keys(date).every(key => keys.includes(key)), 422, 'validation', 'Each date must contain only supported date fields.');
    const id = date.id ?? crypto.randomUUID();
    requireThat(typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id) && !seen.has(id), 422, 'validation', 'Date identifiers must be unique within this record.');
    seen.add(id);
    requireThat(typeof date.label === 'string' && date.label.trim() && date.label.length <= 180 && !date.label.includes('\0'), 422, 'validation', 'Every date needs a name of at most 180 characters.');
    requireThat(validSchedule(date.dueAt), 422, 'validation', 'Every named date needs a real ISO date or a timestamp with an explicit time zone.');
    const category = date.category ?? 'other', notes = date.notes ?? '', completed = date.completed ?? false;
    requireThat(SCHEDULED_DATE_CATEGORIES.includes(category), 422, 'validation', 'Choose a supported date category.');
    requireThat(typeof notes === 'string' && notes.length <= 4000 && !notes.includes('\0'), 422, 'validation', 'Date notes must be text of at most 4,000 characters.');
    requireThat(typeof completed === 'boolean', 422, 'validation', 'Date completion must be true or false.');
    return { id, label: date.label.trim(), dueAt: date.dueAt, category, notes: notes.trim(), completed };
  });
}

/** Avoid spreadsheet execution when exporting user-provided cells. */
export function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  const neutral = /^[\t\r\n ]*[=+@-]/.test(text) ? `'${text}` : text;
  return `"${neutral.replaceAll('"', '""')}"`;
}
