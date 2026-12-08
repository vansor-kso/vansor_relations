import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { MARKER_ICONS, MARKER_COLORS, markerAppearance, markerBadgeHtml, markerIconSvg, downloadMarkerSvg } from '../lib/map/icons.js'
import { ROLE_COLORS } from '../lib/model.js'

/** Relative sRGB luminance used to check glyph/background contrast. */
function luminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map(value => parseInt(value, 16) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722
}

test('only recognised IDs can produce SVG or enter marker styles', () => {
  for (const value of ['<script>alert(1)</script>', '" onload="alert(1)', 'constructor', '__proto__', null, {}]) {
    assert.equal(markerIconSvg(value), '')
    assert.equal(downloadMarkerSvg(value, 'blue'), '')
    const appearance = markerAppearance({ data: { mapIcon: value, mapColor: value } }, null, 'red; background:url(javascript:alert(1))')
    assert.equal(appearance.custom, false)
    const html = markerBadgeHtml(appearance)
    assert.ok(!/script|onload|javascript|url\(/.test(html))
    assert.match(html, /--pin-color:#728694/)
  }
})

test('location choices override only the appearance fields that are explicitly set', () => {
  const stakeholder = { data: { mapIcon: 'satellite', mapColor: 'purple' } }
  assert.deepEqual(markerAppearance(stakeholder, null), markerAppearance(stakeholder, { data: { mapIcon: '', mapColor: '' } }))
  const iconOnly = markerAppearance(stakeholder, { data: { mapIcon: 'radar' } })
  assert.equal(iconOnly.iconId, 'radar'); assert.equal(iconOnly.colorId, 'purple')
  const colorOnly = markerAppearance(stakeholder, { data: { mapColor: 'white' } })
  assert.equal(colorOnly.iconId, 'satellite'); assert.equal(colorOnly.colorId, 'white')
  assert.equal(markerAppearance(stakeholder, { data: { mapIcon: 'unknown', mapColor: '#123456' } }).colorId, 'purple')
})

test('automatic markers keep their role colour and colour-only choices stay visible', () => {
  const automatic = markerAppearance({ data: {} }, null, '#138a72')
  assert.equal(automatic.background, '#138a72'); assert.equal(automatic.custom, false)
  assert.ok(!markerBadgeHtml(automatic).includes('symbol-pin'))
  const white = markerAppearance({ data: { mapColor: 'white' } })
  assert.ok(markerBadgeHtml(white, true).includes('symbol-pin selected-pin'))
  assert.ok(markerBadgeHtml(white).includes('marker-centre-dot'))
  assert.notEqual(white.foreground, white.background); assert.notEqual(white.border, white.background)
})

test('every selectable palette colour supplies a clearly contrasting glyph', () => {
  assert.equal(MARKER_COLORS.length, 8)
  for (const color of MARKER_COLORS) {
    const values = [luminance(color.foreground), luminance(color.background)].sort((a, b) => a - b)
    assert.ok((values[1] + .05) / (values[0] + .05) >= 4.5, `${color.label} lacks sufficient glyph contrast`)
    assert.match(color.border, /^#[\da-f]{6}$/i)
  }
})

test('a selected symbol stays readable when it inherits any automatic relationship colour', () => {
  for (const background of [...Object.values(ROLE_COLORS), '#728694', '#ffffff', '#000000', '#777777']) {
    const appearance = markerAppearance({ data: { mapIcon: 'satellite' } }, null, background)
    const values = [luminance(appearance.foreground), luminance(appearance.background)].sort((a, b) => a - b)
    assert.ok((values[1] + .05) / (values[0] + .05) >= 4.5, `Unreadable glyph on ${background}`)
    assert.ok(markerBadgeHtml(appearance).includes(`--pin-ink:${appearance.foreground}`))
  }
})

test('all twenty local icons can be downloaded in every colour without external resources', () => {
  assert.equal(new Set(MARKER_ICONS.map(icon => icon.id)).size, 20)
  for (const icon of MARKER_ICONS) {
    const asset = readFileSync(new URL(`../../nextcloud/vansor_relations/img/map/${icon.id}.svg`, import.meta.url), 'utf8')
    assert.equal(asset.trim(), markerIconSvg(icon.id))
    for (const color of MARKER_COLORS) {
      const svg = downloadMarkerSvg(icon.id, color.id)
      assert.match(svg, /<svg/); assert.ok(svg.includes(color.background)); assert.ok(svg.includes(color.foreground))
      assert.ok(!/href=|<script|<image|<foreignObject/.test(svg))
    }
  }
})

test('fictional review fixtures cover the full icon-colour matrix with linked locations', () => {
  const { records } = JSON.parse(readFileSync(new URL('../../tests/fixtures/map/marker-gallery.json', import.meta.url), 'utf8'))
  assert.equal(records.length, 320)
  assert.equal(new Set(records.map(record => record.id)).size, 320)
  const stakeholders = records.filter(record => record.kind === 'organization')
  const pairs = new Set(stakeholders.map(record => `${record.data.mapIcon}:${record.data.mapColor}`))
  assert.equal(pairs.size, 160)
  for (const record of stakeholders) {
    assert.ok(record.name.startsWith('Review demo ·'))
    assert.ok(record.data.description.includes('Fictional'))
    const sites = records.filter(site => site.kind === 'site' && site.data.organizationId === record.id)
    assert.equal(sites.length, 1)
    assert.ok(Math.abs(sites[0].data.latitude) <= 90 && Math.abs(sites[0].data.longitude) <= 180)
    assert.ok(!('ownerId' in record || 'workspaceId' in record || 'allowedUserIds' in record))
  }
})
