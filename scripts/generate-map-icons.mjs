/** Regenerate local SVG assets and the explicitly fictional marker review matrix. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { MARKER_ICONS, MARKER_COLORS, markerIconSvg } from '../web/lib/map/icons.js'
import { writeCsv } from '../web/lib/import/csv.js'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const iconDirectory = path.join(root, 'nextcloud/vansor_relations/img/map')
const fixtureDirectory = path.join(root, 'tests/fixtures/map')
mkdirSync(iconDirectory, { recursive: true }); mkdirSync(fixtureDirectory, { recursive: true })

for (const icon of MARKER_ICONS) writeFileSync(path.join(iconDirectory, `${icon.id}.svg`), `${markerIconSvg(icon.id)}\n`)

const headers = ['id', 'kind', 'name', 'roles', 'status', 'priority', 'tags', 'description', 'mapIcon', 'mapColor', 'locationName', 'locationType', 'precision', 'latitude', 'longitude']
const csv = [headers]; const records = []
for (const [row, icon] of MARKER_ICONS.entries()) for (const [column, color] of MARKER_COLORS.entries()) {
  const id = `marker-review-${icon.id}-${color.id}`
  const name = `Review demo · ${icon.label} · ${color.label}`
  const description = 'Fictional marker demonstration only. This is not a real stakeholder. Coordinates form a synthetic test grid and do not represent a business address.'
  const latitude = Number((69 - row * 1.15).toFixed(4)); const longitude = -6 + column * 4
  const values = { id, kind: 'organization', name, roles: 'Other', status: 'active', priority: 'normal', tags: 'Marker gallery;Fictional review', description, mapIcon: icon.id, mapColor: color.id, locationName: `${name} · Synthetic review position`, locationType: 'Test site', precision: 'region', latitude, longitude }
  csv.push(headers.map(header => values[header] ?? ''))
  records.push({ id, kind: 'organization', name, roles: ['Other'], status: 'active', priority: 'normal', tags: ['Marker gallery', 'Fictional review'], data: { description, mapIcon: icon.id, mapColor: color.id } })
  records.push({ id: `${id}-site`, kind: 'site', name: values.locationName, roles: ['Other'], status: 'active', priority: 'normal', tags: ['Marker gallery', 'Fictional review'], data: { organizationId: id, description, locationType: 'Test site', precision: 'region', latitude, longitude } })
}
writeFileSync(path.join(fixtureDirectory, 'marker-gallery.csv'), writeCsv(csv))
writeFileSync(path.join(fixtureDirectory, 'marker-gallery.json'), `${JSON.stringify({ records }, null, 2)}\n`)

const width = 1120; const height = 1146
let gallery = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title description"><title id="title">Stakeholder marker library</title><desc id="description">Twenty SVG symbols in red, green, yellow, black, white, blue, purple and orange. Each symbol can use any colour.</desc><rect width="${width}" height="${height}" fill="#ffffff"/><g font-family="Arial, sans-serif" fill="#17202b"><text x="28" y="38" font-size="25" font-weight="700">Stakeholder marker library</text><text x="28" y="65" font-size="15" fill="#536579">20 symbols · 8 colours · every combination is selectable</text>`
for (const [column, color] of MARKER_COLORS.entries()) gallery += `<text x="${235 + column * 116}" y="106" font-size="14" text-anchor="middle">${color.label}</text>`
for (const [row, icon] of MARKER_ICONS.entries()) {
  const y = 138 + row * 50
  gallery += `<path d="M28 ${y + 24}H1092" stroke="#e8edf1"/><text x="28" y="${y + 5}" font-size="15">${icon.label}</text>`
  for (const [column, color] of MARKER_COLORS.entries()) {
    const x = 235 + column * 116
    gallery += `<g transform="translate(${x} ${y})"><circle r="17" fill="${color.background}" stroke="${color.border}" stroke-width="1.5"/><g transform="translate(-12 -12)" fill="none" stroke="${color.foreground}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${icon.path}"/></g></g>`
  }
}
gallery += '</g></svg>\n'
writeFileSync(path.join(root, 'docs/marker-icon-gallery.svg'), gallery)
console.log(`Generated ${MARKER_ICONS.length} SVG assets and ${MARKER_ICONS.length * MARKER_COLORS.length} fictional stakeholder marker examples.`)
