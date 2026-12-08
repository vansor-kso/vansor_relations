/** Shared, exact email rules. These contain no Mail account IDs or message content. */
const MAX_RULES = 30;
const MAX_INPUTS = 300;
const LOCAL_PART = /^[a-z0-9!#$%&'+/=?^_`{|}~.-]+$/i;

/** Normalize a public DNS name; wildcards apply only as the optional *@ prefix. */
function domain(value, prefix = true) {
  if (typeof value !== 'string') throw new Error('Enter domain names as text.');
  const result = value.trim().toLowerCase().replace(prefix ? /^(?:\*@|@)/ : /$^/, '');
  const labels = result.split('.');
  if (result.length > 253 || labels.length < 2 || labels.some(label =>
    label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
    throw new Error('Use an exact domain, for example grants.example.org. Subdomains are separate rules.');
  }
  return result;
}

/** Normalize a single address without interpreting wildcards or display names. */
function address(value) {
  if (typeof value !== 'string') throw new Error('Enter email addresses as text.');
  const result = value.trim().toLowerCase(), parts = result.split('@');
  if (result.length > 254 || parts.length !== 2 || parts[0].length > 64 || !LOCAL_PART.test(parts[0])
    || parts[0].startsWith('.') || parts[0].endsWith('.') || parts[0].includes('..')) {
    throw new Error('Use a complete email address, for example person@example.org, without a display name or wildcard.');
  }
  domain(parts[1], false);
  return result;
}

/** Validate before de-duplicating; reject malformed values instead of dropping rules. */
function list(value, normalizer) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_INPUTS) throw new Error('Provide an array containing up to 30 email rules.');
  const result = [...new Set(value.map(item => normalizer(item)))];
  if (result.length > MAX_RULES) throw new Error('Use at most 30 distinct values in each email rule list.');
  return result;
}

/** Validate exact addresses from a form, CSV import, or API request. */
export function normalizeMailAddresses(value) { return list(value, address); }

/** Accept example.org, @example.org or *@example.org as the same exact domain. */
export function normalizeMailDomains(value) { return list(value, domain); }

/** Existing contact addresses participate unless the record explicitly opts out. */
export function effectiveMailRules(recordData = {}) {
  if (recordData.mailTrackingEnabled === false) return { addresses: [], domains: [] };
  const addresses = normalizeMailAddresses(recordData.mailAddresses);
  if (recordData.mailIncludeContactAddresses !== false) {
    for (const value of [recordData.email, recordData.secondaryEmail]) {
      try { if (value) addresses.push(address(value)); } catch { /* Older invalid contact fields are not search rules. */ }
    }
  }
  return { addresses: [...new Set(addresses)], domains: normalizeMailDomains(recordData.mailDomains) };
}
