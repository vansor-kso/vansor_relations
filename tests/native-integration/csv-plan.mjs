/** Run the import wizard's actual pure modules for the native HTTP test harness. */
import { readFileSync } from 'node:fs'
import { parseTable } from '../../web/lib/import/csv.js'
import { csvSourceRows, suggestMapping, mappingProblems } from '../../web/lib/import/records.js'
import { buildImportPlan, serverRowErrors, rejectionReport } from '../../web/lib/import/plan.js'

const input = JSON.parse(readFileSync(0, 'utf8'))
const table = parseTable(readFileSync(new URL(`../fixtures/import/${input.fixture}`, import.meta.url), 'utf8'))
const mixed = table.headers.includes('kind')
const mappings = suggestMapping(table.headers, 'organization', mixed)
const sources = csvSourceRows(table, mappings, 'organization')
const plan = buildImportPlan(sources, input.existing || [], input.choices || {}, input.excluded || {})
const serverErrors = serverRowErrors(input.serverResult, plan)
process.stdout.write(JSON.stringify({
  delimiter: table.delimiter, mappingProblems: mappingProblems(mappings, 'organization'),
  sourceLines: sources.map(row => row.line), plan, serverErrors,
  rejectedCsv: rejectionReport(table.headers, sources, [...plan.errors, ...serverErrors], plan.skipped),
}))
