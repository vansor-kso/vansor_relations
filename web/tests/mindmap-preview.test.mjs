import assert from 'node:assert/strict'
import test from 'node:test'
import { createMindmapPreview } from '../lib/mindmap/preview.js'

/** Advance a deterministic clock so pointer transit races do not depend on test timing. */
function fixture(canShow = () => true) {
  let now = 0
  let nextId = 0
  const timers = new Map()
  const changes = []
  const controller = createMindmapPreview(value => changes.push(value), {
    canShow,
    schedule(callback, delay) { const id = ++nextId; timers.set(id, { callback, at: now + delay }); return id },
    cancel(id) { timers.delete(id) },
  })
  function advance(milliseconds) {
    const end = now + milliseconds
    while (true) {
      const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!next) break
      const [id, timer] = next
      now = timer.at
      timers.delete(id)
      timer.callback()
    }
    now = end
  }
  return { controller, advance, current: () => changes.at(-1), changes }
}

const secondNode = { type: 'node', id: 'secondNode', side: 'right' }
const taylor = { type: 'node', id: 'taylor', side: 'left' }

test('crossing a neighbouring card on the way to a preview retains the intended action target', () => {
  const { controller, advance, current, changes } = fixture()
  controller.show(secondNode)
  controller.leave()
  controller.show(taylor)
  advance(120)
  controller.leave()
  advance(100)
  controller.keep()
  advance(2000)
  assert.equal(current(), secondNode)
  assert.equal(changes.length, 1)
})

test('entering the preview cancels replacement even if graph mouseleave was not delivered', () => {
  const { controller, advance, current } = fixture()
  controller.show(secondNode)
  controller.show(taylor)
  advance(200)
  controller.keep()
  advance(600)
  assert.equal(current(), secondNode)
})

test('a deliberate hover can replace the preview after a short pause', () => {
  const { controller, advance, current } = fixture()
  controller.show(secondNode)
  controller.show(taylor)
  advance(399)
  assert.equal(current(), secondNode)
  advance(1)
  assert.equal(current(), taylor)
})

test('keyboard focus switches immediately and cancels an earlier pending hover', () => {
  const { controller, advance, current } = fixture()
  const connection = { type: 'edge', id: 'works-at', side: 'right' }
  controller.show(secondNode)
  controller.show(taylor)
  controller.show(connection, true)
  assert.equal(current(), connection)
  advance(2000)
  assert.equal(current(), connection)
})

test('leaving dismisses after the grace period while explicit close cancels pending updates', () => {
  const { controller, advance, current } = fixture()
  controller.show(secondNode)
  controller.leave()
  advance(1199)
  assert.equal(current(), secondNode)
  advance(1)
  assert.equal(current(), null)
  controller.show(secondNode)
  controller.show(taylor)
  controller.close()
  advance(2000)
  assert.equal(current(), null)
})

test('unmounting cancels replacement and dismissal callbacks', () => {
  const { controller, advance, changes } = fixture()
  controller.show(secondNode)
  controller.show(taylor)
  controller.dispose()
  advance(2000)
  assert.equal(changes.length, 1)
  controller.leave()
  controller.dispose()
  advance(2000)
  assert.equal(changes.length, 1)
})

test('opening a detail drawer blocks resize-induced hover and pending previews until it closes', () => {
  let drawerOpen = false
  const { controller, advance, current } = fixture(() => !drawerOpen)
  controller.show(secondNode)
  controller.show(taylor)
  drawerOpen = true
  advance(400)
  assert.equal(current(), null)
  controller.show(secondNode, true)
  assert.equal(current(), null)
  advance(2000)
  assert.equal(current(), null)
  drawerOpen = false
  controller.show(taylor)
  assert.equal(current(), taylor)
})
