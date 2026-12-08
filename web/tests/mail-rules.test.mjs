import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMailAddresses, normalizeMailDomains, effectiveMailRules } from '../../shared/mail-rules.js';

test('email rules normalize exact lists and domain shorthand without arbitrary wildcards', () => {
  assert.deepEqual(normalizeMailAddresses([' A+Grants@example.org ', 'a+grants@EXAMPLE.org']), ['a+grants@example.org']);
  assert.deepEqual(normalizeMailDomains(['*@Grants.Example.org', '@grants.example.org', 'GRANTS.EXAMPLE.ORG']), ['grants.example.org']);
  assert.deepEqual(normalizeMailAddresses(null), []);
  for (const value of ['*@example.org', 'Name <a@example.org>', 'a@@example.org', '.a@example.org', 'a..b@example.org', 'a@example.org%']) {
    assert.throws(() => normalizeMailAddresses([value]));
  }
  for (const value of ['*.example.org', 'example.org%', 'example.org/path', 'https://example.org', 'example', 'bad-.org', '-bad.org']) {
    assert.throws(() => normalizeMailDomains([value]));
  }
  assert.throws(() => normalizeMailAddresses('a@example.org'));
  assert.throws(() => normalizeMailDomains(Array.from({ length: 31 }, (_, i) => `d${i}.example.org`)));
});

test('effective tracking respects both opt-outs and deduplicates existing contact addresses', () => {
  const data = { mailAddresses: ['primary@example.org'], mailDomains: ['example.org'], email: 'PRIMARY@example.org', secondaryEmail: 'extra@example.org' };
  assert.deepEqual(effectiveMailRules(data), { addresses: ['primary@example.org', 'extra@example.org'], domains: ['example.org'] });
  assert.deepEqual(effectiveMailRules({ ...data, mailIncludeContactAddresses: false }), { addresses: ['primary@example.org'], domains: ['example.org'] });
  assert.deepEqual(effectiveMailRules({ ...data, mailTrackingEnabled: false }), { addresses: [], domains: [] });
  assert.deepEqual(effectiveMailRules({ email: 'legacy invalid', secondaryEmail: '' }), { addresses: [], domains: [] });
});
