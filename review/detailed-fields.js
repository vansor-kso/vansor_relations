import schema from '../shared/detail-schema.json' with { type: 'json' };
import { requireThat } from './errors.js';
import { normalizeMailAddresses, normalizeMailDomains } from '../shared/mail-rules.js';
import { normalizeDocumentChecklist } from '../shared/document-workspaces.js';

/** Apply the shared optional business-field schema without silently coercing values. */
export function extractDetailedFields(kind, data) {
  const result = {};
  if (Object.hasOwn(data, 'documentChecklist')) {
    try { result.documentChecklist = normalizeDocumentChecklist(data.documentChecklist); }
    catch (error) { requireThat(false, 422, 'validation', `${error.field || 'documentChecklist'}: ${error.message}`); }
    delete data.documentChecklist;
  }
  for (const [field, rule] of Object.entries(schema[kind] || {})) {
    if (!Object.hasOwn(data, field)) continue;
    const value = data[field];
    delete data[field];
    const valid = (condition, message) => requireThat(condition, 422, 'validation', field + ': ' + message);
    if (['email-list', 'domain-list'].includes(rule.type)) {
      try { result[field] = (rule.type === 'email-list' ? normalizeMailAddresses : normalizeMailDomains)(value); }
      catch (error) { valid(false, error.message); }
      continue;
    }
    if (rule.type === 'text-list') {
      valid(Array.isArray(value) && value.length <= (rule.maxItems || 50), 'Use a bounded list of text labels.');
      valid(value.every(item => typeof item === 'string' && item.trim() && item.length <= (rule.maxLength || 100) && !item.includes('\0')), 'Use nonempty text labels within the supported size.');
      result[field] = [...new Set(value.map(item => item.trim()))];
      continue;
    }
    if (value === null) { result[field] = null; continue; }
    if (['integer', 'number'].includes(rule.type)) {
      valid(typeof value === 'number' && Number.isFinite(value)
        && (rule.type !== 'integer' || Number.isInteger(value))
        && value >= rule.min && value <= rule.max, 'Enter a valid number within the supported range.');
      result[field] = value;
      continue;
    }
    if (rule.type === 'boolean') {
      valid(typeof value === 'boolean', 'Choose true or false.');
      result[field] = value;
      continue;
    }
    valid(typeof value === 'string' && !value.includes('\0') && value.length <= (rule.type === 'longtext' ? 30000 : 2048), 'Enter a supported text value.');
    const text = value.trim();
    if (text) {
      if (rule.options) valid(rule.options.includes(text), 'Choose a supported value.');
      if (rule.type === 'currency') valid(/^[A-Z]{3}$/.test(text), 'Use a three-letter uppercase currency code.');
      if (rule.type === 'email') valid(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text), 'Enter a valid email address.');
      if (rule.type === 'url') {
        let url;
        try { url = new URL(text); } catch { valid(false, 'Enter a complete http or https URL.'); }
        valid(['https:', 'http:'].includes(url.protocol) && !url.username && !url.password, 'Use a complete http or https URL without credentials.');
      }
      if (rule.type === 'month') valid(/^\d{4}-(0[1-9]|1[0-2])$/.test(text), 'Enter a calendar month in YYYY-MM format.');
      if (rule.type === 'date') {
        const date = new Date(text + 'T00:00:00Z');
        valid(/^\d{4}-\d{2}-\d{2}$/.test(text) && Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === text, 'Enter a real date in YYYY-MM-DD format.');
      }
    }
    result[field] = text;
  }
  return result;
}
