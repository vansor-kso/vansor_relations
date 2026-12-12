import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceDocumentMigration } from '../lib/documents/migration.js'

test('migration advances only the acknowledged journal identity and stops on completion', async () => {
  const requests = []; const progress = []
  const result = await advanceDocumentMigration({ planHash: 'reviewed' }, {
    run: async body => { requests.push(body); return { migration: { id: 'm1', status: requests.length === 2 ? 'completed' : 'running' } } },
    readStatus: async () => { throw new Error('Unnecessary read') }, onProgress: state => progress.push(state.status),
  })
  assert.deepEqual(requests, [{ planHash: 'reviewed' }, { migrationId: 'm1' }])
  assert.deepEqual(progress, ['running', 'completed'])
  assert.equal(result.status, 'completed')
})

test('uncertain mutation reads progress once and never repeats a move automatically', async () => {
  let runs = 0; let reads = 0; const shown = []
  await assert.rejects(advanceDocumentMigration({ planHash: 'reviewed' }, {
    run: async () => { runs++; throw new Error('Lost response') },
    readStatus: async () => { reads++; return { migration: { id: 'saved', status: 'running', moved: 1 } } },
    onProgress: state => shown.push(state),
  }), error => error.message === 'Lost response' && error.migration.moved === 1)
  assert.equal(runs, 1); assert.equal(reads, 1); assert.equal(shown[0].id, 'saved')
})

test('paused server work and a switched workspace cannot trigger another step', async () => {
  let calls = 0
  const paused = await advanceDocumentMigration({ migrationId: 'm1' }, {
    run: async () => { calls++; return { migration: { id: 'm1', status: 'paused', error: { code: 'source_changed' } } } }, readStatus: async () => ({}),
  })
  assert.equal(calls, 1); assert.equal(paused.status, 'paused')
  let current = true; let displayed = false
  const switched = await advanceDocumentMigration({ migrationId: 'm1' }, {
    run: async () => { current = false; return { migration: { id: 'm1', status: 'running' } } },
    readStatus: async () => ({}), isCurrent: () => current, onProgress: () => { displayed = true },
  })
  assert.equal(switched, null); assert.equal(displayed, false)
})

test('a stop requested during a move waits for its acknowledgement and stops before another folder', async () => {
  let release; let stopRequested = false; const calls = []; const progress = []
  const pending = new Promise(resolve => { release = resolve })
  const flight = advanceDocumentMigration({ planHash: 'reviewed' }, {
    run: async body => { calls.push(['run', body]); return pending },
    stop: async body => { calls.push(['stop', body]); return { migration: { id: 'm1', status: 'stopped', moved: 1 } } },
    shouldStop: () => stopRequested, readStatus: async () => { throw new Error('Unnecessary read') },
    onProgress: state => progress.push(state.status),
  })
  stopRequested = true
  assert.deepEqual(calls, [['run', { planHash: 'reviewed' }]], 'a native move is never raced by a stop request')
  release({ migration: { id: 'm1', status: 'running', moved: 1, pending: 3 } })
  const result = await flight
  assert.deepEqual(calls, [['run', { planHash: 'reviewed' }], ['stop', { migrationId: 'm1' }]])
  assert.deepEqual(progress, ['running', 'stopped'])
  assert.equal(result.moved, 1)
})

test('a lost stop response reconciles once without continuing the migration', async () => {
  let stops = 0; let runs = 0; let reads = 0; const progress = []
  await assert.rejects(advanceDocumentMigration({ migrationId: 'm1' }, {
    run: async () => { runs++; return { migration: { id: 'm1', status: 'running' } } },
    stop: async () => { stops++; throw new Error('Stop response lost') }, shouldStop: () => true,
    readStatus: async () => { reads++; return { migration: { id: 'm1', status: 'stopped', moved: 2 } } },
    onProgress: state => progress.push(state.status),
  }), error => error.message === 'Stop response lost' && error.migration.status === 'stopped')
  assert.equal(runs, 1); assert.equal(stops, 1); assert.equal(reads, 1)
  assert.deepEqual(progress, ['running', 'stopped'])
})

test('finishing the last folder wins over a simultaneous stop and a workspace switch never stops another journal', async () => {
  let stops = 0
  const completed = await advanceDocumentMigration({ migrationId: 'm1' }, {
    run: async () => ({ migration: { id: 'm1', status: 'completed' } }),
    stop: async () => { stops++; }, shouldStop: () => true, readStatus: async () => ({}),
  })
  assert.equal(completed.status, 'completed'); assert.equal(stops, 0)
  let current = true
  const switched = await advanceDocumentMigration({ migrationId: 'old' }, {
    run: async () => { current = false; return { migration: { id: 'old', status: 'running' } } },
    stop: async () => { stops++; }, shouldStop: () => true,
    isCurrent: () => current, readStatus: async () => ({}),
  })
  assert.equal(switched, null); assert.equal(stops, 0)
})
