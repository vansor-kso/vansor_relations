/** Public Mail envelopes are candidates: always enforce exact record rules locally. */
const text = (value, limit = 600) => String(value ?? '').replace(/<[^>]*>/g, '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').slice(0, limit)
const address = value => String(value ?? '').trim().toLowerCase()
const id = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null

/** Keep only the viewer's own accounts; delegated accounts require a separate explicit product policy. */
export function ownMailAccounts(rows) {
  if (!Array.isArray(rows)) throw new Error('Mail returned an unsupported account response. Open Mail and retry.')
  return rows.filter(row => row.isDelegated !== true && id(row.id)).map(row => ({
    id: id(row.id), email: text(row.email, 254), name: text(row.name, 255),
    aliases: Array.isArray(row.aliases) ? row.aliases.map(alias => text(alias.email, 254)).filter(Boolean) : [],
  }))
}

/** Ignore Mail-marked junk, trash, drafts and non-selectable/shared folders, including nested folders. */
export function eligibleMailboxes(rows, accountId) {
  if (!Array.isArray(rows)) throw new Error('Mail returned an unsupported folder response. Open Mail and retry.')
  const result = new Map()
  const visit = entries => {
    for (const row of entries) {
      const roles = [...(Array.isArray(row.specialUse) ? row.specialUse : []), row.specialRole]
        .map(value => String(value ?? '').replace(/^\\/, '').toLowerCase())
      const attributes = (Array.isArray(row.attributes) ? row.attributes : []).map(value => String(value).toLowerCase())
      if (id(row.databaseId) && Number(row.accountId) === accountId && !row.shared
        && !roles.some(role => ['junk', 'trash', 'drafts'].includes(role))
        && !attributes.includes('\\noselect')) result.set(id(row.databaseId), { id: id(row.databaseId), accountId })
      if (Array.isArray(row.mailboxes)) visit(row.mailboxes)
    }
  }
  visit(rows)
  return [...result.values()]
}

/** Split encoded recipient queries to keep each public GET comfortably below typical URL limits. */
export function mailFilters(rules, direction) {
  const values = [...new Set([...(rules.addresses || []), ...(rules.domains || []).map(domain => `@${domain}`)])]
  const fields = direction === 'received' ? ['from'] : direction === 'sent' ? ['to', 'cc', 'bcc'] : ['from', 'to', 'cc', 'bcc']
  const filters = []
  for (const field of fields) {
    let chunk = []
    for (const value of values) {
      const token = `${field}:${encodeURIComponent(value)}`
      if (chunk.length && encodeURIComponent([...chunk, token].join(' ')).length > 1600) {
        filters.push(chunk.join(' ')); chunk = []
      }
      chunk.push(token)
    }
    if (chunk.length) filters.push(chunk.join(' '))
  }
  return filters
}

/** Substring searches never establish a match; only complete addresses or exact domains do. */
export function mailMatches(value, rules) {
  const email = address(value), parts = email.split('@')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return []
  const result = []
  if ((rules.addresses || []).includes(email)) result.push({ type: 'address', value: email })
  if ((rules.domains || []).includes(parts[1])) result.push({ type: 'domain', value: parts[1] })
  return result
}

/** Project an authorized singleton envelope to safe plain text; never use its arbitrary links/HTML. */
export function matchingEnvelope(row, mailbox, account, rules, direction, threadUrlTemplate, viewerAddresses = []) {
  if (!id(row.databaseId) || Number(row.mailboxId) !== mailbox.id || !Number.isSafeInteger(Number(row.dateInt)) || Number(row.dateInt) < 0 || Number(row.dateInt) > 253402300799) return null
  if (row.flags?.deleted || row.flags?.draft || row.flags?.['$junk']) return null
  const groups = Object.fromEntries(['from', 'to', 'cc', 'bcc'].map(key => [key, Array.isArray(row[key]) ? row[key] : []]))
  const own = new Set([account.email, ...account.aliases, ...viewerAddresses].map(address))
  const sent = groups.from.some(from => own.has(address(from.email)))
  const receivedMatches = !sent && direction !== 'sent' ? groups.from.flatMap(from => mailMatches(from.email, rules)) : []
  const sentMatches = sent && direction !== 'received' ? [...groups.to, ...groups.cc, ...groups.bcc].flatMap(to => mailMatches(to.email, rules)) : []
  const matches = [...new Map([...receivedMatches, ...sentMatches].map(match => [`${match.type}:${match.value}`, match])).values()]
  if (!matches.length) return null
  const url = threadUrlTemplate.replace('{mailboxId}', String(mailbox.id)).replace('{messageId}', String(id(row.databaseId)))
  return {
    id: id(row.databaseId), accountId: account.id, mailboxId: mailbox.id,
    subject: text(row.subject, 512), sentAt: new Date(Number(row.dateInt) * 1000).toISOString(),
    snippet: text(row.previewText), hasAttachments: Boolean(row.flags?.hasAttachments), unread: !row.flags?.seen,
    direction: sent ? 'sent' : 'received', matchedBy: matches, url,
    recipientsTruncated: ['from', 'to', 'cc'].some(key => groups[key].length > 50),
    ...Object.fromEntries(['from', 'to', 'cc'].map(key => [key, groups[key].slice(0, 50).map(item => ({ email: text(item.email, 254), name: text(item.label, 255) }))])),
  }
}

/** One order shared by individual pages and the combined visible results. */
export function sortMail(items) {
  return items.sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt) || b.id - a.id || b.accountId - a.accountId)
}
