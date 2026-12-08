/** Keep user spelling while collapsing accidental duplicate labels. */
export function uniqueTags(values = []) {
  const found = new Map()
  for (const raw of values) {
    if (typeof raw !== 'string') continue
    const tag = raw.trim().replace(/\s+/g, ' ')
    if (tag && !found.has(tag.toLocaleLowerCase())) found.set(tag.toLocaleLowerCase(), tag)
  }
  return [...found.values()]
}

/** A tag filter treats imported and manually entered capitalisation consistently. */
export function hasTag(record, tag) {
  const query = String(tag || '').trim().toLocaleLowerCase()
  return !query || (record.tags || []).some(value => String(value).trim().toLocaleLowerCase() === query)
}

export const SUGGESTED_TAGS = ['RESEARCH', 'CUSTOMER', 'PARTNER', 'SUPPLIER', 'PROJECT', 'FOLLOW-UP']
