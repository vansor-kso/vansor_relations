import test from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, ref } from 'vue'
import { useCalendarImportResults } from '../composables/useCalendarImportResults.js'

/** Exercise the real reactive search state without a browser or Calendar account. */
function fixture(search) {
  const scope = effectScope()
  const controls = { calendarKey: ref('work'), from: ref('2027-01-01'), to: ref('2027-01-31') }
  const state = scope.run(() => useCalendarImportResults(controls, search))
  return { scope, controls, state }
}

test('changing any visible Calendar filter immediately clears old events and selected imports', async () => {
  for (const [key, value] of [['calendarKey', 'personal'], ['from', '2027-01-02'], ['to', '2027-02-28']]) {
    const { scope, controls, state } = fixture(async () => ({ items: [{ url: '/event-a' }], truncated: true }))
    try {
      await state.load(); state.selected.value = new Set(['/event-a'])
      assert.equal(state.events.value.length, 1)
      controls[key].value = value
      assert.deepEqual(state.events.value, [])
      assert.equal(state.selected.value.size, 0)
      assert.equal(state.searched.value, false)
      assert.equal(state.truncated.value, false)
    } finally { scope.stop() }
  }
})

test('late Calendar responses cannot replace results from the newly selected calendar', async () => {
  const requests = []
  const { scope, controls, state } = fixture((calendar, from, to, signal) => new Promise(resolve => requests.push({ calendar, from, to, signal, resolve })))
  try {
    const oldRequest = state.load()
    controls.calendarKey.value = 'new-calendar'
    assert.equal(requests[0].signal.aborted, true)
    const newRequest = state.load()
    requests[1].resolve({ items: [{ url: '/new-event' }], truncated: false }); await newRequest
    requests[0].resolve({ items: [{ url: '/old-event' }], truncated: true }); await oldRequest
    assert.deepEqual(state.events.value.map(event => event.url), ['/new-event'])
    assert.equal(state.truncated.value, false)
    assert.equal(state.loading.value, false)
  } finally { scope.stop() }
})

test('an empty search is distinct from a search not yet performed; invalid periods make no request', async () => {
  let calls = 0
  const { scope, controls, state } = fixture(async () => { calls++; return { items: [], truncated: false } })
  try {
    assert.equal(state.searched.value, false)
    await state.load()
    assert.equal(state.searched.value, true)
    controls.from.value = '2027-02-01'
    await state.load()
    assert.equal(calls, 1)
    assert.equal(state.searched.value, false)
  } finally { scope.stop() }
})

test('a replaced request error cannot hide the latest successful search', async () => {
  let rejectOld; let calls = 0
  const { scope, controls, state } = fixture(() => ++calls === 1 ? new Promise((resolve, reject) => { rejectOld = reject }) : Promise.resolve({ items: [{ url: '/current' }], truncated: false }))
  try {
    const oldRequest = state.load()
    controls.to.value = '2027-02-28'
    await state.load()
    rejectOld(new Error('Old calendar is unavailable')); await oldRequest
    assert.equal(state.error.value, '')
    assert.deepEqual(state.events.value.map(event => event.url), ['/current'])
  } finally { scope.stop() }
})
