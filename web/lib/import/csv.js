/** Bounded CSV/TSV parsing, preserving physical source lines for useful reports. */
export const IMPORT_LIMITS = Object.freeze({ bytes: 2 * 1024 * 1024, rows: 1000, records: 1000, columns: 128, cell: 50000 })
export const DELIMITERS = Object.freeze([{ value: ',', label: 'Comma (,)' }, { value: ';', label: 'Semicolon (;)' }, { value: '\t', label: 'Tab' }])

/** Count separators outside quoted fields; favour a consistent multi-column header. */
export function detectDelimiter(text) {
  const counts = Object.fromEntries(DELIMITERS.map(({ value }) => [value, [0]]))
  let quoted = false; let row = 0
  for (let index = 0; index < text.length && row < 20; index++) {
    const character = text[index]
    if (character === '"') {
      if (quoted && text[index + 1] === '"') index++
      else quoted = !quoted
    } else if (!quoted && (character === '\n' || character === '\r')) {
      if (character === '\r' && text[index + 1] === '\n') index++
      row++; for (const values of Object.values(counts)) values.push(0)
    } else if (!quoted && counts[character]) counts[character][row]++
  }
  const score = delimiter => {
    const values = counts[delimiter]; const first = values[0]
    return first ? 100 * values.filter(value => value === first).length / values.length + Math.min(first, 20) : -1
  }
  return DELIMITERS.map(item => item.value).sort((a, b) => score(b) - score(a))[0]
}

/** Parse a spreadsheet without executing formulas or discarding malformed rows. */
export function parseTable(text, delimiter = 'auto') {
  if (typeof text !== 'string') throw new Error('Choose a UTF-8 text file.')
  if (new TextEncoder().encode(text).byteLength > IMPORT_LIMITS.bytes) throw new Error('Choose a file smaller than 2 MiB. Split larger imports into batches.')
  const source = text.replace(/^\uFEFF/, '')
  const separator = delimiter === 'auto' ? detectDelimiter(source) : delimiter
  if (!DELIMITERS.some(item => item.value === separator)) throw new Error('Choose comma, semicolon or tab as the delimiter.')
  const physicalRows = []; let cells = []; let value = ''; let quoted = false; let closed = false
  let line = 1; let startLine = 1; let rowErrors = []
  const cell = () => { cells.push(value); value = ''; closed = false; if (cells.length > IMPORT_LIMITS.columns) throw new Error('Use no more than 128 columns in one import.') }
  const row = () => {
    cell()
    if (cells.some(item => item.trim() !== '')) physicalRows.push({ line: startLine, cells, errors: rowErrors })
    if (physicalRows.length > IMPORT_LIMITS.rows + 1) throw new Error('Each file supports up to 1,000 data rows. Split this file into smaller batches.')
    cells = []; rowErrors = []; startLine = line + 1
  }
  for (let index = 0; index < source.length; index++) {
    const character = source[index]
    if (character === '"') {
      if (quoted && source[index + 1] === '"') { value += '"'; index++ }
      else if (quoted) { quoted = false; closed = true }
      else if (!value && !closed) quoted = true
      else { rowErrors.push('A quote appears inside an unquoted field. Surround the whole field with quotes.'); value += character }
    } else if (!quoted && character === separator) cell()
    else if (character === '\n' || character === '\r') {
      const newline = character === '\r' && source[index + 1] === '\n' ? '\r\n' : character
      if (newline.length === 2) index++
      if (quoted) value += newline
      else row()
      line++
    } else {
      if (closed && character.trim()) { rowErrors.push('Unexpected text after a closing quote.'); closed = false }
      if (!closed || character.trim()) value += character
    }
    if (value.length > IMPORT_LIMITS.cell) throw new Error(`The field starting on line ${startLine} is too long. Split long notes into smaller records.`)
  }
  if (quoted) throw new Error(`The CSV has an unclosed quoted field starting on line ${startLine}.`)
  if (value || cells.length) row()
  if (!physicalRows.length) throw new Error('This CSV is empty.')
  const header = physicalRows.shift()
  if (header.errors.length) throw new Error(`Header: ${header.errors[0]}`)
  const headers = header.cells.map(item => item.trim())
  if (headers.some(item => !item) || new Set(headers.map(item => item.normalize('NFKC').toLowerCase())).size !== headers.length) throw new Error('CSV column names must be non-empty and unique (ignoring letter case).')
  const rows = physicalRows.map((entry, index) => ({ ...entry, key: `row-${index}`, errors: [...new Set([...entry.errors, ...(entry.cells.length === headers.length ? [] : [`CSV row ${entry.line} has ${entry.cells.length} cells; expected ${headers.length}.`])])] }))
  return { headers, rows, delimiter: separator }
}

/** Quote CSV safely; neutralise spreadsheet formulas in downloaded reports. */
export function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value)
  if (!(typeof value === 'number' && Number.isFinite(value)) && /^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

/** Write interoperable UTF-8 CSV with a BOM for desktop spreadsheet programs. */
export function writeCsv(rows) { return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n' }
