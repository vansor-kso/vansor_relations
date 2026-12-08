import { requireThat } from './errors.js';
import { PRIORITY_WEIGHTS } from '../shared/constants.js';
import { normalizeFundingPartners } from '../shared/funding-partners.js';
import { normalizeFundingApplications } from '../shared/funding-applications.js';
import { normalizeProductPriorityRubric, normalizeProductPriorityRatings } from '../shared/product-priority-rubric.js';

const DATE_STATUSES = ['confirmed', 'provisional', 'rolling', 'unknown', 'planned', 'window', 'awaiting', 'portal'];
const check = (condition, field, message) => requireThat(condition, 422, 'validation', `${field}: ${message}`);

/** Retain the source certainty; an undated call cannot silently become a commitment. */
function dateStatus(date, status, field) {
  check(status !== 'confirmed' || Boolean(date), field, 'A confirmed deadline needs an exact date.');
  check(!date || !['unknown', 'rolling', 'awaiting', 'portal'].includes(status), field, 'A dated cutoff needs confirmed, provisional, planned or window certainty.');
}

/** Find a matching local wall-clock instant; reject daylight-saving gaps. */
function validLocalCutoff(date, time, timeZone) {
  const wanted = Date.parse(`${date}T${time}:00Z`);
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  let candidate = wanted;
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map(part => [part.type, part.value]));
    const local = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
    if (local === wanted) return true;
    candidate += wanted - local;
  }
  return false;
}

function phase(input) {
  const allowed = ['id', 'name', 'dueAt', 'dateStatus', 'dateText', 'time', 'timezone', 'condition', 'sourceUrl', 'sourceReference', 'done'];
  check(input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).every(key => allowed.includes(key)), 'deadlines', 'Use supported phase fields.');
  const result = { ...input, id: input.id ?? crypto.randomUUID(), dateStatus: input.dateStatus ?? 'unknown', done: input.done ?? false };
  check(typeof result.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(result.id), 'deadlines.id', 'Use a stable identifier.');
  check(typeof result.name === 'string' && result.name.trim() && result.name.length <= 255 && !result.name.includes('\0'), 'deadlines.name', 'Enter a deadline name of at most 255 characters.');
  result.name = result.name.trim();
  check(DATE_STATUSES.includes(result.dateStatus), 'deadlines.dateStatus', 'Choose the deadline certainty.');
  check(typeof result.done === 'boolean', 'deadlines.done', 'Completion must be true or false.');
  for (const field of ['dateText', 'condition', 'sourceUrl', 'sourceReference', 'dueAt']) {
    const value = result[field];
    if (value == null) continue;
    check(typeof value === 'string' && !value.includes('\0') && value.length <= (['dateText', 'condition'].includes(field) ? 30000 : 2048), `deadlines.${field}`, 'Enter text within the supported size.');
    result[field] = value.trim();
  }
  if (result.dueAt) {
    const date = new Date(result.dueAt + 'T00:00:00Z');
    check(/^\d{4}-\d{2}-\d{2}$/.test(result.dueAt) && Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === result.dueAt, 'deadlines.dueAt', 'Enter a real YYYY-MM-DD date.');
  }
  if (result.sourceUrl) {
    let url;
    try { url = new URL(result.sourceUrl); } catch { check(false, 'deadlines.sourceUrl', 'Use a complete URL.'); }
    check(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password, 'deadlines.sourceUrl', 'Use an http or https URL without credentials.');
  }
  dateStatus(result.dueAt, result.dateStatus, 'deadlines.dueAt');
  check(Boolean(result.time) === Boolean(result.timezone), 'deadlines.timezone', 'A cutoff time needs its time zone.');
  if (result.time) {
    check(typeof result.time === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(result.time) && typeof result.timezone === 'string' && Boolean(result.dueAt), 'deadlines.time', 'Use HH:mm, a time zone and a date.');
    check(!/^[+-]/.test(result.timezone), 'deadlines.timezone', 'Use an IANA time zone.');
    try { check(validLocalCutoff(result.dueAt, result.time, result.timezone), 'deadlines.time', 'The local cutoff falls in a daylight-saving time gap.'); }
    catch (error) { if (error.status) throw error; check(false, 'deadlines.timezone', 'Use an IANA time zone.'); }
  } else {
    check([null, undefined, ''].includes(result.time) && [null, undefined, ''].includes(result.timezone), 'deadlines.time', 'Use text for cutoff time and time zone.');
  }
  return result;
}

/** Cross-field rules complement the shared scalar schema on native and review APIs. */
export function validatePlanningFields(kind, data) {
  if (!['funding', 'initiative'].includes(kind)) return;
  for (const [start, end] of [['startAt', 'endAt'], ...(kind === 'funding' ? [['amountMin', 'amountMax'], ['referenceMin', 'referenceMax'], ['windowStartMonth', 'windowEndMonth']] : [])]) {
    if (data[start] != null && data[end] != null && data[start] !== '' && data[end] !== '') check(data[start] <= data[end], end, 'The upper bound must be on or after the lower bound.');
  }
  if (kind === 'initiative') {
    if (data.priorityRatings !== undefined) {
      try { data.priorityRatings = normalizeProductPriorityRatings(data.priorityRatings); }
      catch (error) { check(false, error.field, error.message); }
    }
    check(data.valueAmount == null || Boolean(data.currency), 'currency', 'Choose the currency for the estimated value.');
    check(data.developmentCost == null || Boolean(data.currency), 'currency', 'Choose the currency for the development estimate.');
    check(data.tamAmount == null || Boolean(data.tamCurrency), 'tamCurrency', 'Choose the currency for the market-size estimate.');
    check(data.trl == null || data.targetTrl == null || data.targetTrl >= data.trl, 'targetTrl', 'Target TRL must be at least the current TRL.');
    return;
  }
  check((data.latitude != null) === (data.longitude != null), 'latitude', 'Provide both coordinates or leave both unknown.');
  if (data.partnerNeeds !== undefined || data.partnerAssignments !== undefined) {
    try { Object.assign(data, normalizeFundingPartners(data)); }
    catch (error) { check(false, error.field, error.message); }
  }
  if (data.applications !== undefined) {
    try { data.applications = normalizeFundingApplications(data.applications); }
    catch (error) { check(false, error.field || 'applications', error.message); }
  }
  if (!data.deadlines?.length || data.deadlineAt) dateStatus(data.deadlineAt, data.deadlineStatus || 'unknown', 'deadlineAt');
  if (data.deadlines !== undefined) {
    check(Array.isArray(data.deadlines) && data.deadlines.length <= 200, 'deadlines', 'Provide at most 200 deadline phases.');
    data.deadlines = data.deadlines.map(phase);
    check(new Set(data.deadlines.map(item => item.id)).size === data.deadlines.length, 'deadlines.id', 'Deadline identifiers must be unique.');
  }
}

/** A shared rubric has five explicit percentages, including deliberately disabled criteria. */
export function validatePriorityWeights(value) {
  const keys = Object.keys(PRIORITY_WEIGHTS);
  check(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length
    && keys.every(key => Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= 100)
    && Object.values(value).reduce((sum, item) => sum + item, 0) === 100, 'priorityWeights', 'Use all five whole percentages totalling 100.');
  return value;
}

/** Product rubric validation never changes the funding percentages. */
export function validateProductPriorityRubric(value) {
  try { return normalizeProductPriorityRubric(value); }
  catch (error) { check(false, error.field, error.message); }
}
