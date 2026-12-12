import assert from 'node:assert/strict'
import test from 'node:test'
import { locationBounds, selectedMapLocation, tooltipOffset, visibleLongitude, worldOffsets } from '../lib/map/geometry.js'
import { withinMapBounds } from '../lib/map/layers.js'

const point = (latitude, longitude) => ({ latitude, longitude })

test('date-line markers occupy the same visible world as the viewport filter', () => {
  const bounds = { south: -10, north: 10, west: 170, east: 190 }
  for (const longitude of [-175, 175, 180, -180]) {
    assert.equal(withinMapBounds(0, longitude, bounds), true)
    const shown = visibleLongitude(longitude, 180)
    assert.ok(shown >= bounds.west && shown <= bounds.east)
    assert.equal((shown - longitude) % 360, 0)
  }
  assert.equal(visibleLongitude(175, -180), -185)
  assert.equal(visibleLongitude(12, 360), 372)
})

test('fitting locations chooses the compact date-line arc and preserves the original coordinates', () => {
  const points = [point(-8, 179), point(10, -177), point(0, 180)]
  const before = JSON.stringify(points)
  assert.deepEqual(locationBounds(points, 180), [[-8, 179], [10, 183]])
  assert.deepEqual(locationBounds(points, -180), [[-8, -181], [10, -177]])
  assert.equal(JSON.stringify(points), before)
})

test('compact bounds also handle ordinary sites, zero, duplicate meridians and invalid coordinates', () => {
  assert.deepEqual(locationBounds([point(55, 12), point(59, 18)]), [[55, 12], [59, 18]])
  assert.deepEqual(locationBounds([point(0, 0)]), [[0, 0], [0, 0]])
  assert.deepEqual(locationBounds([point(5, 180), point(6, -180)], 180), [[5, 180], [6, 180]])
  assert.equal(locationBounds([point(91, 0), point(0, 181), point(null, 0)]), null)
  assert.equal(locationBounds([]), null)
})

test('offline geography follows the neighbouring world copies used for markers and selection', () => {
  assert.deepEqual(worldOffsets(0), [-360, 0, 360])
  assert.deepEqual(worldOffsets(185), [0, 360, 720])
  assert.deepEqual(worldOffsets(-185), [-720, -360, 0])
  assert.deepEqual(worldOffsets(730), [360, 720, 1080])
})

test('fitting a large linked-location fanout does not exceed JavaScript argument limits', () => {
  const points = Array.from({ length: 200000 }, (_, index) => point(index % 181 - 90, 12))
  assert.deepEqual(locationBounds(points), [[-90, 12], [90, 12]])
})

test('mouse and keyboard-centre selection normalise coordinates without asserting address accuracy', () => {
  const entered = { country: 'Example country', relatedIds: ['example-id'], precision: 'exact' }
  const picked = selectedMapLocation(entered, 55.12345678, 372.3456789)
  assert.deepEqual(picked, { ...entered, latitude: 55.123457, longitude: 12.345679, precision: 'unknown' })
  assert.equal(entered.precision, 'exact')
  assert.deepEqual(selectedMapLocation({}, 0, -180), { latitude: 0, longitude: -180, precision: 'unknown' })
  for (const [lat, lon] of [[91, 0], [NaN, 0], [0, Infinity], [null, 0]]) assert.equal(selectedMapLocation({}, lat, lon), null)
})

test('tooltip stays clear of all four map edges and centred tips do not move', () => {
  const viewport = { left: 60, top: 135, right: 380, bottom: 500 }
  for (const left of [-40, 68, 160, 303]) for (const top of [50, 143, 315, 456]) {
    const box = { left, top, right: left + 205, bottom: top + 100 }
    const { x, y } = tooltipOffset(viewport, box)
    assert.ok(left + x >= 68 && box.right + x <= 372)
    assert.ok(top + y >= 143 && box.bottom + y <= 492)
    if (left === 68 && top === 315) assert.deepEqual({ x, y }, { x: 0, y: 0 })
  }
})
