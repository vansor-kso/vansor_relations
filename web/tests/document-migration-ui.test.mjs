import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, h, nextTick, reactive } from 'vue'

const url = new URL('../components/documents/DocumentMigrationSettings.vue', import.meta.url)
const { descriptor } = parse(await readFile(url, 'utf8'), { filename: url.pathname })
const source = compileScript(descriptor, { id: 'document-migration-controls' }).content
  .replace(/^import NcButton from .+$/m, 'const NcButton = {};')
  .replace(/^import \{ (documentMigrationStatus, .+) \} from .+$/m, 'const { $1 } = globalThis.migrationFixture;')
  .replace(/from (['"])([^'"]+)\1/g, (_, quote, module) => 'from ' + JSON.stringify(module.startsWith('.') ? new URL(module, url).href : import.meta.resolve(module)))

/** Exercise the panel's real Vue setup and watchers with a read-only Files fixture. */
async function mount(t, destination) {
  const previous = globalThis.migrationFixture
  const writes = []
  const props = reactive({ revision: 3, workspaceId: 'example-workspace' })
  globalThis.migrationFixture = {
    documentMigrationStatus: async () => ({ migration: { status: 'completed', section: 'funding', destination } }),
    previewDocumentMigration: async input => ({ ...input, canStart: false, entries: [
      { action: 'blocked' }, { action: 'move' }, { action: 'excluded' }, { action: 'keep' },
    ] }),
    runDocumentMigration: async body => { writes.push(body); return {} },
  }
  const { default: panel } = await import('data:text/javascript;base64,' + Buffer.from(source + '\n//' + t.name).toString('base64'))
  const renderer = createRenderer({ createElement: () => ({}), insert() {}, remove() {} })
  let state
  const app = renderer.createApp({ setup() {
    state = panel.setup(props, { emit() {}, expose() {} })
    return () => h('div')
  } })
  app.mount({})
  t.after(() => { app.unmount(); globalThis.migrationFixture = previous })
  await nextTick()
  return { state, props, writes }
}

test('continuing a completed section prepares the next one without carrying permissions or moving files', async t => {
  const { state, props, writes } = await mount(t, { id: 17, canUpload: true })
  state.includeRestricted.value = true
  await nextTick()
  state.confirmAccess.value = state.confirmRestricted.value = true
  state.prepareNextSection()
  await nextTick()
  assert.equal(state.section.value, 'stakeholders')
  assert.equal(state.destination.value.id, 17)
  assert.equal(state.includeRestricted.value, false)
  assert.equal(state.confirmAccess.value, false)
  assert.equal(state.confirmRestricted.value, false)
  assert.equal(state.plan.value, null)
  await state.preview()
  assert.deepEqual(state.counts.value, { move: 1, keep: 1, excluded: 1, blocked: 1 })
  state.showBlocked.value = true
  assert.deepEqual(state.rows.value, [{ action: 'blocked' }])
  state.confirmAccess.value = true
  await state.run()
  assert.deepEqual(writes, [])
  props.workspaceId = 'other'
  await nextTick()
  assert.equal(state.destination.value, null)
  assert.equal(state.plan.value, null)
  assert.equal(state.showBlocked.value, false)
})

test('a previous destination that is no longer writable cannot be reused', async t => {
  const { state, writes } = await mount(t, { id: 17, canUpload: false })
  state.prepareNextSection()
  assert.equal(state.section.value, 'funding')
  assert.equal(state.destination.value, null)
  assert.deepEqual(writes, [])
})
