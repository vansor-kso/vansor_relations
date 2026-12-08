import { requireThat } from './errors.js';

/** Validate configured custom details without discarding unknown imported columns. */
export function validateCustomFields(record, settings = {}) {
  const values = record.data.customFields || {};
  for (const definition of settings.customFields || []) {
    if (definition.kinds?.length && !definition.kinds.includes(record.kind)) continue;
    const value = values[definition.key];
    const blank = value === undefined || value === null || (typeof value === 'string' && !value.trim());
    const message = 'Check ' + definition.label + ' (' + (definition.type || 'text') + ').';
    if (blank) { requireThat(!definition.required, 422, 'validation', definition.label + ' is required.'); continue; }
    let valid = typeof value === 'string';
    if (definition.type === 'number') valid = typeof value === 'number' && Number.isFinite(value);
    if (definition.type === 'boolean') valid = typeof value === 'boolean';
    if (definition.type === 'select') valid = (definition.options || []).includes(value);
    if (definition.type === 'email') valid = typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    if (definition.type === 'url') {
      try { const url = new URL(value); valid = typeof value === 'string' && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password; }
      catch { valid = false; }
    }
    if (definition.type === 'date') {
      const date = new Date(String(value) + 'T00:00:00Z');
      valid = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
    }
    requireThat(valid, 422, 'validation', message);
  }
}
