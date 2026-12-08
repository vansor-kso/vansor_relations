/** Generate fictional review records; importing remains an explicit app action. */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { MARKER_ICONS, MARKER_COLORS } from '../web/lib/map/icons.js'
import { writeCsv, parseTable } from '../web/lib/import/csv.js'
import { csvSourceRows, suggestMapping } from '../web/lib/import/records.js'
import { buildImportPlan } from '../web/lib/import/plan.js'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const destination = path.join(root, 'tests/browser-fixtures')
const rows = []

/** Use synthetic locations explicitly described as a review grid, never real offices. */
function stakeholder(id, label, icon, colour, column, row) {
  return {
    id, kind: 'organization', name: `Icon demo · ${label}`, roles: icon === 'customer' ? 'Customer' : 'Partner',
    status: 'active', priority: 'normal', tags: 'Review example;Icon gallery',
    description: 'Fictional marker example. This synthetic grid is not a real organisation or business address.',
    mapIcon: icon, mapColor: colour, latitude: 46 + row * 3, longitude: 1 + column * 4,
    city: `Demonstration grid ${row + 1}.${column + 1}`, precision: 'region',
  }
}
MARKER_ICONS.forEach((icon, index) => rows.push(stakeholder(`review10-icon-${icon.id}`, icon.label, icon.id, MARKER_COLORS[index % MARKER_COLORS.length].id, index % 5, Math.floor(index / 5))))
MARKER_COLORS.forEach((colour, index) => rows.push(stakeholder(`review10-colour-${colour.id}`, `Satellite · ${colour.label}`, 'satellite', colour.id, index % 4, 5 + Math.floor(index / 4))))

const productExamples = [
  { id: 'planner', name: 'Task planning tool', productLine: 'Software examples', offeringType: 'software', topic: 'Workflow management', technologies: 'Forms; scheduling', trl: 6, targetTrl: 8, stage: 'in-progress', valueAmount: 10000, revenueProbability: 50, effortDays: 20, developmentCost: 5000, scores: [4, 4, 3, 4, 3], startAt: '2027-01-05', endAt: '2027-03-15', dueAt: '2027-03-22', next: 'Review the fictional workflow with an example user.', first: ['Prototype review', '2027-02-05', 'review'], second: ['Example workshop', '2027-03-08', 'meeting'], customer: 'customer' },
  { id: 'organizer', name: 'Modular desk organiser', productLine: 'Hardware examples', offeringType: 'hardware', topic: 'Workspace organisation', technologies: 'Mechanical design; prototyping', trl: 4, targetTrl: 6, stage: 'planned', valueAmount: 12000, revenueProbability: 40, effortDays: 30, developmentCost: 8000, scores: [3, 3, 2, 4, 2], startAt: '2027-02-01', endAt: '2027-07-30', dueAt: '2027-08-06', next: 'Review the example dimensions and assembly requirements.', first: ['Assembly review', '2027-03-31', 'review'], second: ['Example demonstration', '2027-06-18', 'delivery'], customer: 'partner' },
  { id: 'logger', name: 'Room temperature logger', productLine: 'Hardware examples', offeringType: 'hardware', topic: 'Indoor comfort', technologies: 'Temperature measurement; display', trl: 3, targetTrl: 5, stage: 'evaluating', valueAmount: 15000, revenueProbability: 30, effortDays: 40, developmentCost: 10000, scores: [3, 2, 2, 3, 2], startAt: '2027-04-01', endAt: '2027-11-12', dueAt: '2027-11-19', next: 'Check the fictional user need before estimating further work.', first: ['Requirements review', '2027-04-23', 'review'], second: ['Prototype decision', '2027-09-10', 'decision'], customer: 'research' },
  { id: 'connector', name: 'Spreadsheet import connector', productLine: 'Software examples', offeringType: 'software', topic: 'Document handling', technologies: 'CSV parsing; validation', trl: 5, targetTrl: 7, stage: 'planned', valueAmount: 8000, revenueProbability: 60, effortDays: 15, developmentCost: 4000, scores: [3, 4, 4, 4, 4], startAt: '2027-01-18', endAt: '2027-03-31', dueAt: '2027-04-07', next: 'Agree the example file structure and validation checks.', first: ['File format workshop', '2027-02-01', 'meeting'], second: ['Import review', '2027-03-19', 'review'], customer: 'customer' },
  { id: 'workshop', name: 'Introductory training workshop', productLine: 'Service examples', offeringType: 'service', topic: 'Skills development', technologies: 'Teaching materials; facilitation', trl: 7, targetTrl: 8, stage: 'planned', valueAmount: 3000, revenueProbability: 70, effortDays: 10, developmentCost: 1500, scores: [3, 5, 4, 4, 4], startAt: '2027-02-08', endAt: '2027-04-16', dueAt: '2027-04-23', next: 'Review the fictional workshop outline and learning goals.', first: ['Workshop preparation', '2027-02-08', 'meeting'], second: ['Materials review', '2027-04-09', 'review'], customer: 'research' },
]
for (const example of productExamples) {
  const [valueScore, easeScore, demandScore, fitScore, confidenceScore] = example.scores
  const { id, name, scores, next, first, second, customer, ...details } = example
  rows.push({
    id: `review10-product-${id}`, kind: 'initiative', name: `Example · ${name}`, initiativeType: 'product',
    status: 'active', priority: 'normal', tags: 'Review example;Roadmap example',
    description: 'Entirely fictional product example. Names, maturity, money, dates and ratings are synthetic and do not describe an actual business.',
    ...details, currency: 'EUR', valueBasis: 'Illustrative annual revenue after launch', revenueHorizon: 'First full year after launch',
    trlEvidence: 'Illustrative maturity for testing the tool; replace with actual test reports.',
    tamAmount: details.valueAmount * 20, tamCurrency: 'EUR', tamBasis: 'Fictional annual segment estimate; no market research claim.',
    customerEvidence: 'Fictional discussion scenario only; no real customer commitment is asserted.',
    strategicFitNotes: 'Illustrative connection to the stated product family. Review before making decisions.',
    marketEvidenceUrl: 'https://example.invalid/market-evidence', valueScore, easeScore, demandScore, fitScore, confidenceScore,
    decisionNotes: next, relatedIds: `review10-icon-${customer};review10-icon-partner`,
    date1Label: first[0], date1At: first[1], date1Category: first[2],
    date2Label: second[0], date2At: second[1], date2Category: second[2],
  })
}
rows.push({ id: 'review10-product-garden', kind: 'initiative', name: 'Example · garden planning notebook', initiativeType: 'idea', stage: 'idea',
  status: 'active', priority: 'normal', tags: 'Review example;Roadmap example', productLine: 'Exploration', offeringType: 'software',
  topic: 'Garden organisation', technologies: 'Forms; note taking', trl: 2, targetTrl: 3,
  description: 'Fictional early idea. Commercial estimates, dates and ratings are deliberately unknown.',
  decisionNotes: 'Interview potential users before estimating demand or scheduling work.', relatedIds: 'review10-icon-research' })

const headers = [...new Set(rows.flatMap(row => Object.keys(row)))]
const csv = writeCsv([headers, ...rows.map(row => headers.map(key => row[key] ?? ''))])
const table = parseTable(csv)
const source = csvSourceRows(table, suggestMapping(table.headers, 'organization', true), 'organization')
const plan = buildImportPlan(source, [])
if (plan.errors.length || plan.globalErrors.length) throw new Error(JSON.stringify({ errors: plan.errors, globalErrors: plan.globalErrors }))
await mkdir(destination, { recursive: true })
await writeFile(path.join(destination, 'product-and-marker-examples.csv'), csv)
await writeFile(path.join(destination, 'product-and-marker-examples.json'), JSON.stringify({ records: plan.records }, null, 2) + '\n')
console.log(`Prepared ${rows.length} fictional CSV rows: 28 stakeholders, 6 products/ideas and 28 linked locations (${plan.records.length} records).`)
