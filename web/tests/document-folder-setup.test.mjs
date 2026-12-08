import assert from 'node:assert/strict'
import test from 'node:test'
import { connectDocumentFolders, documentFolderDestination, documentFolderStatus, verifyDocumentFolderSetup } from '../lib/documents/folder-setup.js'

const folder = (id, path) => ({ id, path, name: path.split('/').at(-1), url: `/index.php/f/${id}`, canUpload: true })
const section = (key = 'funding', id = 12) => ({ key, configured: true, status: 'ready', canWrite: true, folderId: id, subpath: '',
  root: folder(id, `/Team/${key}`), destination: folder(id, `/Team/${key}`), destinationExists: true })
const plan = () => ({ revision: 4, parent: folder(10, '/Team'), canPrepare: true })
const confirmation = () => ({ revision: 5, setup: { prepared: [{ key: 'funding', action: 'created', folder: folder(12, '/Team/Funding') }], kept: ['work'] } })
const settings = () => ({ revision: 5, sections: [section(), section('work', 21)] })

test('folder statuses distinguish real destinations from lazy subpaths, read-only and inaccessible connections', () => {
  assert.equal(documentFolderStatus({ configured: false }).state, 'empty')
  assert.equal(documentFolderStatus(section()).state, 'ready')
  assert.equal(documentFolderStatus({ ...section(), destinationExists: false, destination: null }).state, 'pending')
  assert.equal(documentFolderStatus({ ...section(), canWrite: false }).state, 'warning')
  assert.equal(documentFolderStatus({ ...section(), status: 'unavailable', root: null }).state, 'error')
  assert.equal(documentFolderDestination({ ...section(), root: folder(10, '/Team'), destination: null, subpath: 'Documents/Funding' }), '/Team/Documents/Funding')
  assert.equal(documentFolderDestination({ ...section(), root: null, destination: null }), '')
})

test('one setup action sends only its preview revision and parent, then verifies a fresh settings read', async () => {
  const calls = []
  let releaseRead
  const resultPromise = connectDocumentFolders(plan(), {
    prepare: async body => { calls.push(['prepare', body]); return confirmation() },
    readSettings: () => { calls.push(['read']); return new Promise(resolve => { releaseRead = resolve }) },
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls, [['prepare', { revision: 4, folderId: 10 }], ['read']])
  let finished = false
  resultPromise.then(() => { finished = true })
  await Promise.resolve()
  assert.equal(finished, false, 'a successful write response alone cannot produce a success state')
  releaseRead(settings())
  const result = await resultPromise
  assert.deepEqual({ created: result.created, reused: result.reused, kept: result.kept }, { created: 1, reused: 0, kept: 1 })
  assert.equal(result.settings.sections[1].folderId, 21, 'the existing different destination stays visible')
})

test('a later connection change or revoked access cannot be reported as a verified setup', () => {
  for (const change of [{ folderId: 99 }, { canWrite: false }, { destinationExists: false }, { destination: null }, { status: 'unavailable' }]) {
    const changed = settings()
    Object.assign(changed.sections[0], change)
    assert.throws(() => verifyDocumentFolderSetup(confirmation(), changed), /changed or could not be accessed/)
  }
  assert.throws(() => verifyDocumentFolderSetup(confirmation(), { ...settings(), revision: 4 }), /could not be verified/)
  const reused = confirmation(); reused.setup.prepared[0].action = 'reused'
  assert.equal(verifyDocumentFolderSetup(reused, settings()).created, 0)
  assert.equal(verifyDocumentFolderSetup(reused, settings()).reused, 1)
})

test('a failed final GET requests a refresh and never repeats a potentially completed creation', async () => {
  let posts = 0
  await assert.rejects(connectDocumentFolders(plan(), {
    prepare: async () => { posts++; return confirmation() },
    readSettings: async () => { throw new Error('Connection interrupted.') },
  }), /saved folders could not be checked/)
  assert.equal(posts, 1)
})

test('a stale revision or ambiguous POST failure never triggers another write', async () => {
  let reads = 0; let posts = 0
  const failure = Object.assign(new Error('Settings changed in another session.'), { status: 409 })
  await assert.rejects(connectDocumentFolders(plan(), {
    prepare: async () => { posts++; throw failure }, readSettings: async () => { reads++; return settings() },
  }), error => error === failure)
  assert.equal(posts, 1)
  assert.equal(reads, 0)
})

test('a workspace switch discards late setup results and does not read a different workspace to verify them', async () => {
  let current = true; let reads = 0; let complete
  const pending = connectDocumentFolders(plan(), {
    prepare: () => new Promise(resolve => { complete = resolve }),
    readSettings: async () => { reads++; return settings() }, isCurrent: () => current,
  })
  current = false; complete(confirmation())
  assert.equal(await pending, null)
  assert.equal(reads, 0)
})

test('a blocked or incomplete preview cannot start folder creation', async () => {
  let posts = 0
  const transport = { prepare: async () => { posts++; return confirmation() }, readSettings: async () => settings() }
  for (const invalid of [null, { ...plan(), canPrepare: false }, { ...plan(), revision: null }, { ...plan(), parent: { id: '10' } }]) {
    await assert.rejects(connectDocumentFolders(invalid, transport), /preview first/)
  }
  assert.equal(posts, 0)
})
