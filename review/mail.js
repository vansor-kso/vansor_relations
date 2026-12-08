import { effectiveMailRules } from '../shared/mail-rules.js';

/** Sites review has no Nextcloud Mail accounts; never fabricate mailbox content. */
export async function mailResponse(path, method, repo) {
  if (method !== 'GET') return null;
  const recordPath = path.match(/^\/integrations\/records\/([a-zA-Z0-9_-]+)\/mail$/);
  if (path !== '/integrations/mail/status' && !recordPath) return null;
  const record = recordPath ? await repo.get(recordPath[1]) : null;
  const result = { available: false, status: 'nextcloud-required', version: null, accounts: [], openMailUrl: null,
    reason: 'Email matching is available inside Nextcloud with the Mail app and your connected email account.', refreshSeconds: 60, indexedOnly: true };
  if (!record) return result;
  const effectiveRules = effectiveMailRules(record.data);
  return { ...result, items: [], nextCursor: null, effectiveRules, ruleCount: effectiveRules.addresses.length + effectiveRules.domains.length,
    checkedAt: new Date().toISOString(), recipientsTruncated: false };
}
