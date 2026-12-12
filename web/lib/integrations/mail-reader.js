import { eligibleMailboxes, mailFilters, matchingEnvelope, ownMailAccounts, sortMail } from './mail-matching.js'

const PAGE_SIZE = 100
const REQUEST_BUDGET = 24

/** Build a fixed public endpoint request without accepting sender-supplied URLs. */
function queryUrl(base, parameters) {
  return `${base}?${new URLSearchParams(Object.entries(parameters).filter(([, value]) => value !== null).map(([key, value]) => [key, String(value)]))}`
}

/** List identities through the public account API, without account secrets or delegated mail. */
export async function readMailAccounts(plan, request, signal) {
  if (!plan.available || !plan.publicApi) return plan
  const accounts = ownMailAccounts(await request(plan.publicApi.accountsUrl, signal))
  return { ...plan, available: accounts.length > 0, accounts,
    status: accounts.length ? 'connected' : 'no-accounts', reason: accounts.length ? null : 'Connect an email account in Nextcloud Mail.' }
}

/** Query public OCS endpoints in bounded rounds; private continuation exists only in the open client. */
export async function readMailPage(plan, request, { cursor = null, signal } = {}) {
  if (!plan.available || !plan.publicApi) return plan
  signal?.throwIfAborted()
  const discovered = await readMailAccounts(plan, request, signal)
  if (!discovered.available) return { ...discovered, items: [], nextCursor: null }
  const accounts = discovered.accounts.filter(account => plan.accountId === null || account.id === Number(plan.accountId))
  if (!accounts.length) throw new Error('This Mail account is unavailable or your access changed. Choose all your accounts and retry.')
  const signature = mailScope(discovered)
  if (cursor && (typeof cursor !== 'object' || cursor.signature !== signature)) throw new Error('Email access or matching rules changed. Refresh the first page.')
  // Continuations contain JSON data. This also unwraps Vue proxies without mutating a failed/aborted page.
  const state = cursor ? JSON.parse(JSON.stringify(cursor)) : { signature, accountsToLoad: accounts.map(account => account.id), streams: [], buffer: [], seen: [], warnings: [] }
  const seen = new Set(state.seen), byAccount = new Map(accounts.map(account => [account.id, account]))
  const viewerAddresses = discovered.accounts.flatMap(account => [account.email, ...account.aliases])
  let requests = 0
  while (state.accountsToLoad.length && requests < REQUEST_BUDGET) {
    const accountId = state.accountsToLoad.shift()
    const rows = await request(queryUrl(plan.publicApi.mailboxesUrl, { accountId }), signal); requests++
    const mailboxes = eligibleMailboxes(rows, accountId)
    for (const mailbox of mailboxes) for (const filter of mailFilters(plan.effectiveRules, plan.direction)) {
      state.streams.push({ ...mailbox, filter, before: null })
    }
  }
  const accept = (rows, stream) => {
    if (!Array.isArray(rows)) throw new Error('Mail returned an unsupported message response. Open Mail and retry.')
    for (const row of rows) {
      const item = matchingEnvelope(row, stream, byAccount.get(stream.accountId), plan.effectiveRules, plan.direction, plan.publicApi.threadUrlTemplate, viewerAddresses)
      if (!item) continue
      const key = `${item.accountId}:${item.id}`
      if (!seen.has(key)) { seen.add(key); state.buffer.push(item) }
    }
  }
  // Two slots are reserved for a page and its inclusive timestamp boundary repair.
  while (state.streams.length && requests + 2 <= REQUEST_BUDGET && (!cursor || state.buffer.length < plan.limit)) {
    signal?.throwIfAborted()
    const stream = state.streams.shift()
    const base = plan.publicApi.messagesUrlTemplate.replace('{mailboxId}', String(stream.id))
    const rows = await request(queryUrl(base, { cursor: stream.before, filter: stream.filter, limit: PAGE_SIZE, view: 'singleton' }), signal); requests++
    accept(rows, stream)
    if (rows.length === PAGE_SIZE) {
      const boundary = Math.min(...rows.map(row => Number(row.dateInt)).filter(Number.isSafeInteger))
      if (!Number.isSafeInteger(boundary) || boundary < 0 || (stream.before !== null && boundary >= stream.before)) throw new Error('Mail pagination did not advance. Open Mail to inspect these messages.')
      // Mail has timestamp-only cursors. Re-read the final second inclusively so ordinary ties are not skipped.
      const tied = await request(queryUrl(base, { filter: `${stream.filter} start:${boundary} end:${boundary}`, limit: PAGE_SIZE, view: 'singleton' }), signal); requests++
      accept(tied, stream)
      if (tied.length === PAGE_SIZE && !state.warnings.includes('timestamp-limit')) state.warnings.push('timestamp-limit')
      state.streams.push({ ...stream, before: boundary })
    }
  }
  signal?.throwIfAborted()
  sortMail(state.buffer)
  const items = state.buffer.splice(0, plan.limit)
  // A continuation can return buffered envelopes without visiting their folders again.
  if (cursor) await verifyMailFolders(discovered, items, request, signal)
  state.seen = [...seen]
  const more = state.buffer.length > 0 || state.accountsToLoad.length > 0 || state.streams.length > 0
  return { ...discovered, items, messagesIncluded: true, nextCursor: more ? state : null,
    queryIncomplete: state.accountsToLoad.length > 0 || state.streams.length > 0,
    timestampLimitReached: state.warnings.includes('timestamp-limit'),
    recipientsTruncated: items.some(item => item.recipientsTruncated) }
}

/** Bind private results to one viewer, workspace, record revision, query and set of accounts. */
function mailScope(plan) {
  return JSON.stringify([plan.workspaceId, plan.viewerId, plan.recordId, plan.recordRevision,
    plan.direction, plan.accountId, plan.effectiveRules, plan.accounts])
}

/** Recheck access to visible messages before reading a body or retaining an older page. */
export async function verifyMailAccess(plan, previous, messages, request, signal) {
  const changed = new Error('Email access or matching rules changed. Refresh the first page.')
  if (!plan.available || !plan.publicApi || !previous?.available || !plan.viewerId || !plan.workspaceId) throw changed
  const current = await readMailAccounts(plan, request, signal)
  if (!current.available || mailScope(current) !== mailScope(previous)) throw changed
  await verifyMailFolders(current, messages, request, signal)
  return current
}

/** A cached folder can become shared or inaccessible while an email list stays open. */
async function verifyMailFolders(current, messages, request, signal) {
  const changed = new Error('Email folder access changed. Refresh the first page.')
  for (const accountId of new Set(messages.map(message => message.accountId))) {
    if (!current.accounts.some(account => account.id === accountId) || (current.accountId !== null && current.accountId !== accountId)) throw changed
    const rows = await request(queryUrl(current.publicApi.mailboxesUrl, { accountId }), signal)
    const allowed = new Set(eligibleMailboxes(rows, accountId).map(box => box.id))
    if (messages.some(message => message.accountId === accountId && !allowed.has(message.mailboxId))) throw changed
  }
  signal?.throwIfAborted()
}

/** Read a previously matched message only. Mail enforces its own session and message permissions. */
export async function readMailMessage(plan, previous, message, request, signal) {
  if (!Number.isSafeInteger(message?.id) || message.id <= 0 || !previous?.items?.includes(message)) {
    throw new Error('Refresh the message list before opening this email.')
  }
  const current = await verifyMailAccess(plan, previous, [message], request, signal)
  const base = plan.publicApi.accountsUrl
  if (!base.endsWith('/account/list')) throw new Error('Mail did not supply a supported endpoint.')
  const row = await request(base.slice(0, -'/account/list'.length) + '/message/' + message.id, signal)
  signal?.throwIfAborted()
  const account = current.accounts.find(item => item.id === message.accountId)
  const own = current.accounts.flatMap(item => [item.email, ...item.aliases])
  // The message endpoint supplies an id and full envelope but no mailboxId.
  const match = row?.id === message.id && matchingEnvelope({ ...row, databaseId: row.id, mailboxId: message.mailboxId },
    { id: message.mailboxId }, account, plan.effectiveRules, plan.direction, plan.publicApi.threadUrlTemplate, own)
  if (!match || match.sentAt !== message.sentAt || match.direction !== message.direction) {
    throw new Error('This message changed or no longer matches. Refresh the email list.')
  }
  // Discard attachment metadata, BCC and all other private fields immediately.
  if (row.phishingDetails?.warning || row.smime?.signatureIsValid === false) {
    return { notice: 'Mail flagged this message. Open it in Mail to review the warning.' }
  }
  if (typeof row.body !== 'string' || !row.body.trim()) return { notice: 'No readable text was returned. Open the original in Mail.' }
  if (row.body.length > 1000000) return { notice: 'This message is too large to display here. Open the original in Mail.' }
  return { body: row.body }
}
