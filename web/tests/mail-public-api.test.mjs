import test from 'node:test'
import assert from 'node:assert/strict'
import { reactive } from 'vue'
import { eligibleMailboxes, mailFilters, mailMatches, matchingEnvelope, ownMailAccounts } from '../lib/integrations/mail-matching.js'
import { readMailMessage, readMailPage } from '../lib/integrations/mail-reader.js'

const rules = { addresses: ['exact@partner.example.invalid', 'percent%tag@example.invalid'], domains: ['grants.example.invalid'] }
const account = { id: 1, email: 'team@vansor.example.invalid', aliases: ['alias@vansor.example.invalid'] }
const box = { id: 10, accountId: 1 }
const thread = '/nextcloud/index.php/apps/mail/box/{mailboxId}/thread/{messageId}'
const envelope = (id, from = 'contact@grants.example.invalid', to = account.email, date = 1796601600, flags = {}) => ({
  databaseId: id, mailboxId: 10, dateInt: date, subject: 'Fictional mail', previewText: '<b>Plain</b> preview',
  from: [{ email: from, label: 'Sender' }], to: [{ email: to, label: 'Recipient' }], cc: [], bcc: [], flags,
})
const plan = () => ({ available: true, execution: 'client-public-ocs', workspaceId: 'ws', viewerId: 'viewer', recordId: 'record', recordRevision: 1,
  effectiveRules: rules, accountId: null, direction: 'both', limit: 25,
  publicApi: { accountsUrl: '/nextcloud/ocs/v2.php/apps/mail/account/list', mailboxesUrl: '/nextcloud/ocs/v2.php/apps/mail/ocs/mailboxes',
    messagesUrlTemplate: '/nextcloud/ocs/v2.php/apps/mail/ocs/mailboxes/{mailboxId}/messages', threadUrlTemplate: thread } })
const requestFixture = (read, accounts = [{ ...account, aliases: [{ email: account.aliases[0] }] }]) => async value => {
  const url = new URL(value, 'https://cloud.example.invalid')
  if (url.pathname.endsWith('/account/list')) return accounts
  if (url.pathname.endsWith('/ocs/mailboxes')) return [{ databaseId: 10, accountId: 1, specialUse: ['inbox'], mailboxes: [] }]
  return read(url)
}

test('public account/folder discovery excludes delegated, foreign, shared and non-selectable folders', () => {
  assert.deepEqual(ownMailAccounts([{ ...account, aliases: [{ email: 'a@example.org' }] }, { id: 2, email: 'private@example.org', isDelegated: true }]), [{ id: 1, email: account.email, name: '', aliases: ['a@example.org'] }])
  const rows = ['inbox', 'sent', 'archive', 'trash', 'junk', 'drafts'].map((role, i) => ({ databaseId: i + 1, accountId: 1, specialUse: [role] }))
  rows.push({ databaseId: 20, accountId: 2 }, { databaseId: 21, accountId: 1, shared: true }, { databaseId: 22, accountId: 1, attributes: ['\\Noselect'] })
  assert.deepEqual(eligibleMailboxes(rows, 1).map(item => item.id), [1, 2, 3])
})

test('exact matching rejects substring, lookalike domains and unsafe foreign mailbox envelopes', () => {
  for (const bad of ['notexact@partner.example.invalid', 'a@sub.grants.example.invalid', 'a@grants.example.invalid.evil.org', 'a@evil-grants.example.invalid', 'percentANYtag@example.invalid']) {
    assert.deepEqual(mailMatches(bad, rules), [])
    assert.equal(matchingEnvelope(envelope(1, bad), box, account, rules, 'both', thread), null)
  }
  assert.equal(matchingEnvelope({ ...envelope(1), mailboxId: 99 }, box, account, rules, 'both', thread), null)
  const row = matchingEnvelope(envelope(1, 'Another@GRANTS.EXAMPLE.INVALID'), box, account, rules, 'both', thread)
  assert.equal(row.snippet, 'Plain preview'); assert.equal(row.url, '/nextcloud/index.php/apps/mail/box/10/thread/1')
  assert.equal(row.matchedBy[0].value, 'grants.example.invalid')
})

test('sent/received rules include own aliases and BCC without leaking BCC display recipients', () => {
  const sent = envelope(2, 'alias@vansor.example.invalid', 'somebody@example.invalid')
  sent.bcc = [{ email: 'contact@grants.example.invalid' }]
  const row = matchingEnvelope(sent, box, account, rules, 'sent', thread)
  assert.equal(row.direction, 'sent'); assert.equal('bcc' in row, false)
  assert.equal(matchingEnvelope(sent, box, account, rules, 'received', thread), null)
  sent.from = [{ email: 'stranger@example.invalid' }]
  assert.equal(matchingEnvelope(sent, box, account, rules, 'sent', thread), null)
  for (const flag of ['deleted', 'draft', '$junk']) assert.equal(matchingEnvelope(envelope(3, undefined, undefined, undefined, { [flag]: true }), box, account, rules, 'both', thread), null)
})

test('recipient filter encoding preserves literal plus, percent and colon and bounded URL length', () => {
  const filters = mailFilters({ addresses: ['a+b@example.org', 'percent%tag@example.org'], domains: ['example.org'] }, 'both')
  assert.equal(filters.length, 4)
  assert.match(filters[0], /from:a%2Bb%40example.org/)
  assert.match(filters[0], /from:percent%25tag%40example.org/)
  const long = mailFilters({ addresses: Array.from({ length: 30 }, (_, i) => `${i}${'x'.repeat(50)}@${'y'.repeat(50)}.example.org`), domains: [] }, 'received')
  assert.ok(long.length > 1); assert.ok(long.every(filter => encodeURIComponent(filter).length <= 1600))
  assert.deepEqual(mailFilters({ addresses: [], domains: [] }, 'both'), [])
})

test('received filtering never reclassifies own outgoing mail as an incoming match', () => {
  const selfRules = { addresses: [account.email], domains: [] }
  const outgoing = envelope(4, account.email, 'unrelated@example.invalid')
  assert.equal(matchingEnvelope(outgoing, box, account, selfRules, 'received', thread), null)
  assert.equal(matchingEnvelope(outgoing, box, account, selfRules, 'both', thread), null)
  const partnerRules = { addresses: [account.email, 'contact@grants.example.invalid'], domains: [] }
  outgoing.to = [{ email: 'contact@grants.example.invalid' }]
  assert.equal(matchingEnvelope(outgoing, box, account, partnerRules, 'received', thread), null)
  assert.equal(matchingEnvelope(outgoing, box, account, partnerRules, 'sent', thread).direction, 'sent')
})

test('public reader deduplicates all matching recipient streams and returns only exact plain envelopes', async () => {
  const calls = []
  const result = await readMailPage(plan(), requestFixture(url => { calls.push(url); return [envelope(1), envelope(2, 'a@grants.example.invalid.evil.org')] }))
  assert.equal(result.items.length, 1); assert.equal(result.items[0].id, 1)
  assert.equal(result.nextCursor, null); assert.equal(result.status, 'connected'); assert.equal(result.messagesIncluded, true)
  assert.ok(calls.every(url => url.searchParams.get('view') === 'singleton' && url.searchParams.get('limit') === '100'))
})

test('public reader repairs equal-timestamp boundaries and warns if the upstream100 boundary is saturated', async () => {
  const current = plan(); current.direction = 'received'
  const initial = Array.from({ length: 100 }, (_, i) => envelope(i + 1, undefined, undefined, i < 98 ? 1796601700 - i : 1796601500))
  const tie = [envelope(99, undefined, undefined, 1796601500), envelope(100, undefined, undefined, 1796601500), envelope(101, undefined, undefined, 1796601500)]
  const request = requestFixture(url => url.searchParams.has('cursor') ? [] : url.searchParams.get('filter').includes('start:') ? tie : initial)
  let result = await readMailPage(current, request), ids = result.items.map(item => item.id)
  while (result.nextCursor) { result = await readMailPage(current, request, { cursor: result.nextCursor }); ids.push(...result.items.map(item => item.id)) }
  assert.equal(ids.length, 101); assert.equal(new Set(ids).size, 101); assert.equal(result.timestampLimitReached, false)
  const sameTime = Array.from({ length: 100 }, (_, i) => envelope(i + 1))
  const saturated = await readMailPage(current, requestFixture(url => url.searchParams.has('cursor') ? [] : sameTime))
  assert.equal(saturated.timestampLimitReached, true)
})

test('continuation is private and bound to viewer, workspace, record revision, rules and owned accounts', async () => {
  const current = plan(), request = requestFixture(() => Array.from({ length: 40 }, (_, i) => envelope(i + 1)))
  const first = await readMailPage(current, request)
  assert.ok(first.nextCursor)
  for (const patch of [{ viewerId: 'other' }, { workspaceId: 'other' }, { recordRevision: 2 }, { direction: 'sent' }]) {
    await assert.rejects(() => readMailPage({ ...current, ...patch }, request, { cursor: first.nextCursor }), /changed/)
  }
  await assert.rejects(() => readMailPage({ ...current, accountId: 999 }, request), /unavailable/)
  const before = JSON.stringify(first.nextCursor), controller = new AbortController(); controller.abort()
  await assert.rejects(() => readMailPage(current, request, { cursor: first.nextCursor, signal: controller.signal }), { name: 'AbortError' })
  assert.equal(JSON.stringify(first.nextCursor), before)
})

test('Load more accepts Vue-reactive continuation and never consumes the displayed page state', async () => {
  const current = plan(), request = requestFixture(() => Array.from({ length: 40 }, (_, i) => envelope(i + 1)))
  const first = reactive(await readMailPage(current, request))
  const before = JSON.stringify(first.nextCursor)
  const second = await readMailPage(current, request, { cursor: first.nextCursor })
  assert.equal(first.items.length, 25); assert.equal(second.items.length, 15)
  assert.equal(new Set([...first.items, ...second.items].map(item => item.id)).size, 40)
  assert.equal(second.nextCursor, null)
  assert.equal(JSON.stringify(first.nextCursor), before)
})

test('recipient previews report truncation without dropping exact matches beyond the display limit', async () => {
  const current = plan(); current.direction = 'sent'; current.limit = 1
  const manyRecipients = envelope(2, account.email)
  manyRecipients.to = Array.from({ length: 50 }, (_, i) => ({ email: `person${i}@unrelated.example.invalid`, label: `Person ${i}` }))
  manyRecipients.to.push({ email: 'contact@grants.example.invalid', label: 'Matching recipient' })
  const normal = envelope(1, account.email, 'contact@grants.example.invalid')
  const request = requestFixture(() => [manyRecipients, normal])
  const first = await readMailPage(current, request)
  assert.equal(first.items.length, 1); assert.equal(first.items[0].to.length, 50)
  assert.equal(first.items[0].matchedBy[0].value, 'grants.example.invalid')
  assert.equal(first.items[0].recipientsTruncated, true); assert.equal(first.recipientsTruncated, true)
  const second = await readMailPage(current, request, { cursor: first.nextCursor })
  assert.equal(second.items.length, 1); assert.equal(second.recipientsTruncated, false)
})

test('unavailable, paused and empty-rule plans make no Mail network requests', async () => {
  let calls = 0
  for (const status of ['no-rules', 'disabled', 'not-installed']) {
    const result = await readMailPage({ ...plan(), available: false, status }, async () => { calls++; return [] })
    assert.equal(result.status, status)
  }
  assert.equal(calls, 0)
})

test('on-demand body resolves only an exact match in the same owned account and folder', async () => {
  const current = plan()
  const previous = reactive(await readMailPage(current, requestFixture(() => [envelope(23)])))
  const message = previous.items[0]
  const returned = { ...envelope(23), id: 23, body: 'Hello', attachments: [{ filename: 'private' }], bcc: [{ email: 'hidden@example.invalid' }] }
  const read = (response, updated = current) => readMailMessage(updated, previous, message, requestFixture(url => {
    assert.equal(url.pathname, '/nextcloud/ocs/v2.php/apps/mail/message/23')
    return response
  }))
  assert.deepEqual(await read(returned), { body: 'Hello' })
  for (const patch of [{ id: 42 }, { flags: { deleted: true } }, { from: [{ email: 'unknown@example.invalid' }] }]) {
    await assert.rejects(read({ ...returned, ...patch }), /changed/)
  }
  for (const patch of [{ viewerId: 'another' }, { workspaceId: 'another' }, { available: false }, { recordRevision: 2 }]) {
    await assert.rejects(read(returned, { ...current, ...patch }), /changed/)
  }
  assert.match((await read({ ...returned, phishingDetails: { warning: true } })).notice, /flagged/)
  assert.match((await read({ ...returned, body: null })).notice, /No readable/)
  assert.match((await read({ ...returned, body: 'a'.repeat(1000001) })).notice, /too large/)
  await assert.rejects(readMailMessage(current, previous, { ...message, id: 99 }, () => assert.fail('unexpected request')), /Refresh/)
  const inaccessible = url => {
    if (url.endsWith('/account/list')) return [{ ...account, aliases: [{ email: account.aliases[0] }] }]
    if (url.includes('/ocs/mailboxes?')) return [{ databaseId: 10, accountId: 1, shared: true }]
    assert.fail('must not read a message from a newly shared folder')
  }
  await assert.rejects(readMailMessage(current, previous, message, inaccessible), /changed/)
})

test('a continuation cannot display buffered messages from a revoked Mail folder', async () => {
  const current = { ...plan(), limit: 1 }
  const previous = await readMailPage(current, requestFixture(() => [envelope(1), envelope(2)]))
  assert.equal(previous.nextCursor.buffer.length, 1)
  const noFolders = url => {
    if (url.endsWith('/account/list')) return [{ ...account, aliases: [{ email: account.aliases[0] }] }]
    if (url.includes('/ocs/mailboxes?')) return []
    assert.fail('should only check the account and its folders')
  }
  await assert.rejects(readMailPage(current, noFolders, { cursor: previous.nextCursor }), /folder access changed/)
})
