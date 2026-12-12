import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test, { after } from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, nextTick, reactive } from 'vue'

/** Execute real editor state and watchers; only visual child components are replaced. */
async function loadComponent(relative) {
  const url = new URL(relative, import.meta.url)
  const { descriptor } = parse(await readFile(url, 'utf8'), { filename: url.pathname })
  const compiled = compileScript(descriptor, { id: relative })
  const source = compiled.content.replace(/^import (\w+) from .+$/gm, (_, name) => `const ${name} = { render: () => null };`)
    .replace(/^import \{ recordMail, checkRecordMail, mailUrl, mailAddressLabel, MAIL_STATE_LABELS \} from .+$/m,
      'const recordMail = async () => { throw new Error("Hidden Mail panel must not read messages"); }; const checkRecordMail = recordMail; const mailUrl = () => ""; const mailAddressLabel = () => ""; const MAIL_STATE_LABELS = {};')
    .replace(/^import \{ ([^}]+) \} from ['"].+\/documents\/api\.js['"];?$/gm,
      (_, names) => names.split(',').map(name => `const ${name.trim()} = (...args) => globalThis.workflowDocumentFixture.${name.trim()}(...args);`).join('\n'))
    .replace(/^import ['"].+\.css['"];?$/gm, '')
    .replace(/from (['"])([^'"]+)\1/g, (_, quote, module) => `from ${JSON.stringify(module.startsWith('.') ? new URL(module, url).href : import.meta.resolve(module))}`)
  const { default: component } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
  component.render = () => null
  return component
}
const [MailPanel, ApplicationEditor, ChecklistEditor, ApplicationsPanel, DocumentPanel, MigrationSettings] = await Promise.all([
  loadComponent('../components/integrations/MailPanel.vue'), loadComponent('../components/funding/FundingApplicationEditor.vue'),
  loadComponent('../components/documents/DocumentChecklistEditor.vue'), loadComponent('../components/funding/FundingApplicationsPanel.vue'),
  loadComponent('../components/documents/DocumentWorkspacePanel.vue'), loadComponent('../components/documents/DocumentMigrationSettings.vue'),
])

const previous = { document: globalThis.document, window: globalThis.window, CustomEvent: globalThis.CustomEvent }
const previousFixture = globalThis.workflowDocumentFixture
globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} }
globalThis.window = { dispatchEvent() {}, location: { href: 'https://cloud.example.test/' } }
globalThis.CustomEvent = class { constructor(type, options) { this.type = type; this.detail = options?.detail } }
after(() => { Object.assign(globalThis, previous); globalThis.workflowDocumentFixture = previousFixture })

/** Parent props remain reactive so permission and record switches use the production watchers. */
function mount(t, component, values) {
  const props = reactive(values)
  const renderer = createRenderer({ createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null })
  // Updating the component's own props directly preserves Vue's actual watchers without a DOM dependency.
  const target = renderer.createApp(component, props)
  target.mount({})
  t.after(() => target.unmount())
  return { state: target._instance.setupState, props: target._instance.props }
}

const funding = id => ({ id, kind: 'funding', name: id, revision: 1, data: {} })
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { promise, resolve } }

test('a late Mail tracking save cannot close a different record’s new editor or publish its result there', async t => {
  const saved = deferred(); const changes = []; let writes = 0
  const f = mount(t, MailPanel, { record: funding('first'), active: false, canEdit: true, busy: false,
    save: async () => { writes++; return saved.promise }, onChanged: result => changes.push(result) })
  f.state.configure(); f.state.rulesForm = { validate: () => true }
  const flight = f.state.saveRules()
  assert.equal(writes, 1)
  f.props.record = funding('second'); await nextTick()
  f.state.configure(); assert.equal(f.state.draft.id, 'second')
  saved.resolve({ ...funding('first'), revision: 2 }); await flight
  assert.equal(f.state.editing, true)
  assert.equal(f.state.draft.id, 'second')
  assert.equal(f.state.saving, false)
  assert.deepEqual(changes, [])
})

test('revoking editing closes Mail rules and application drafts before another write', async t => {
  let writes = 0
  const mail = mount(t, MailPanel, { record: funding('first'), active: false, canEdit: true, busy: false, save: async () => { writes++ } })
  mail.state.configure(); mail.state.rulesForm = { validate: () => true }
  mail.props.canEdit = false; await nextTick(); await mail.state.saveRules()
  assert.equal(mail.state.editing, false); assert.equal(mail.state.draft, null); assert.equal(writes, 0)
  const applications = mount(t, ApplicationsPanel, { record: funding('first'), records: [], canEdit: true, busy: false, save: async () => { writes++ } })
  applications.state.open(); assert.ok(applications.state.editing)
  applications.props.canEdit = false; await nextTick(); applications.state.open()
  assert.equal(applications.state.editing, null); assert.equal(applications.state.editingRecord, null)
})

test('application and checklist forms serialize rapid repeated submit actions', async t => {
  for (const component of [ApplicationEditor, ChecklistEditor]) {
    const saved = deferred(); let writes = 0
    const record = funding('first')
    const f = mount(t, component, { record, busy: false, files: [], save: async () => { writes++; return saved.promise } })
    const first = f.state.submit(); const second = f.state.submit()
    assert.equal(writes, 1)
    saved.resolve({ ...record, revision: 2 }); await Promise.all([first, second])
    assert.equal(writes, 1)
  }
})

const workspace = () => ({ recordRevision: 1, canWrite: true, accessible: true, files: [], checklist: [],
  categories: [{ key: 'proposal', canUpload: true, files: [] }, { key: 'background', canUpload: true, files: [] }] })
const settle = async () => { await nextTick(); await new Promise(resolve => setImmediate(resolve)); await nextTick() }

test('Documents jump opens its existing panel and reads Files only after the explicit visible action', async t => {
  const reads = []
  globalThis.workflowDocumentFixture = { hasDocumentWorkspaces: () => true,
    recordDocumentWorkspace: async id => { reads.push(id); return workspace() } }
  const f = mount(t, DocumentPanel, { record: funding('first'), records: [], active: true, canEdit: true, busy: false, save: async record => record })
  await settle()
  assert.deepEqual(reads, [])
  f.state.reveal(); await settle()
  assert.equal(f.state.expanded, true)
  assert.deepEqual(reads, ['first'])
  f.state.reveal(); await settle()
  assert.deepEqual(reads, ['first'], 'a repeated jump neither duplicates the panel nor starts a second read')
  f.props.record = funding('second'); await settle()
  assert.equal(f.state.expanded, false)
  assert.equal(f.state.result, null)
  assert.deepEqual(reads, ['first'], 'the new record remains collapsed and unread')
  f.props.active = false; f.state.reveal(); await settle()
  assert.deepEqual(reads, ['first'], 'a hidden panel cannot read files through the reveal hook')
})

test('a file chooser opened for another record cannot upload into the newly selected record', async t => {
  const uploads = []
  globalThis.workflowDocumentFixture = { hasDocumentWorkspaces: () => true,
    recordDocumentWorkspace: async () => workspace(), uploadDocumentFile: async (...args) => { uploads.push(args); return { workspace: workspace() } } }
  const f = mount(t, DocumentPanel, { record: funding('first'), records: [], active: true, canEdit: true, busy: false, save: async record => record })
  f.state.expanded = true; await settle()
  let chooserOpens = 0; f.state.fileInput = { click: () => { chooserOpens++ } }
  await f.state.chooseUpload(); assert.equal(chooserOpens, 1)
  assert.equal(f.state.uploadTarget.recordId, 'first')
  f.props.record = funding('second'); await settle()
  f.state.expanded = true; await settle()
  await f.state.upload({ target: { files: [{ name: 'first-record.pdf' }], value: 'selected-file' } })
  assert.deepEqual(uploads, [])
  assert.equal(f.state.uploadTarget, null)
})

test('a current chooser retains its chosen category and supports multiple general uploads', async t => {
  const uploads = []
  globalThis.workflowDocumentFixture = { hasDocumentWorkspaces: () => true,
    recordDocumentWorkspace: async () => workspace(), uploadDocumentFile: async (...args) => { uploads.push(args); return { workspace: workspace() } } }
  const f = mount(t, DocumentPanel, { record: funding('first'), records: [], active: true, canEdit: true, busy: false, save: async record => record })
  f.state.expanded = true; await settle()
  f.state.category = 'background'; await f.state.chooseUpload()
  assert.equal(f.state.uploadTarget.checklistItemId, undefined)
  f.state.category = 'proposal'
  await f.state.upload({ target: { files: [{ name: 'guide.pdf' }, { name: 'criteria.pdf' }], value: 'selected-file' } })
  assert.deepEqual(uploads.map(([id, category, file]) => [id, category, file.name]),
    [['first', 'background', 'guide.pdf'], ['first', 'background', 'criteria.pdf']])
})

test('migration UI accepts stop during its first move and sends it only after that folder finishes', async t => {
  const step = deferred(); const calls = []
  globalThis.workflowDocumentFixture = {
    documentMigrationStatus: async () => ({ migration: null }),
    runDocumentMigration: async body => { calls.push(['run', body]); return step.promise },
    stopDocumentMigration: async body => { calls.push(['stop', body]); return { migration: { id: 'm1', status: 'stopped' } } },
  }
  const f = mount(t, MigrationSettings, { workspaceId: 'workspace', revision: 1, disabled: false })
  await settle()
  f.state.plan = { canStart: true, revision: 1, section: 'funding', folderId: 10, planHash: 'checked', includeRestricted: false }
  f.state.confirmAccess = true
  const flight = f.state.run()
  assert.equal(f.state.busy, true); assert.equal(f.state.moving, true)
  await f.state.stop()
  assert.equal(f.state.stopRequested, true); assert.equal(calls.length, 1)
  step.resolve({ migration: { id: 'm1', status: 'running', canResume: true } })
  await flight
  assert.deepEqual(calls[1], ['stop', { migrationId: 'm1' }])
  assert.equal(f.state.state.status, 'stopped'); assert.equal(f.state.busy, false); assert.equal(f.state.moving, false)
})
