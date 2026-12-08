import assert from 'node:assert/strict'
import test from 'node:test'
import { documentWorkspaceResponse } from '../../review/document-workspaces.js'
import { ApiError } from '../../review/errors.js'

const query = values => new URLSearchParams(values)
const repo = { async get(id) { return { id, revision: 3, kind: 'funding', data: {} } } }

test('standalone document summaries never fabricate Files presence or readiness', async () => {
  const result = await documentWorkspaceResponse('/document-workspaces/summary', 'GET', repo, query({ ids: 'first,second' }))
  assert.equal(result.items.length, 2)
  assert.ok(result.items.every(item => item.status === 'nextcloud-required' && item.progress === null && !item.accessible && !item.initialized))
})

test('standalone document reads retain record access checks and reject oversized summaries', async () => {
  const denied = { async get() { throw new ApiError(404, 'record_unavailable', 'Record unavailable.') } }
  await assert.rejects(documentWorkspaceResponse('/document-workspaces/records/private/manifest', 'GET', denied, query({})), error => error.status === 404)
  await assert.rejects(documentWorkspaceResponse('/document-workspaces/summary', 'GET', repo, query({ ids: Array.from({ length: 51 }, (_, index) => String(index)).join(',') })), error => error.status === 422)
})

test('standalone review refuses document mutations instead of claiming files were uploaded', async () => {
  for (const path of ['settings', 'records/item/upload', 'records/item/copy', 'records/item/brief', 'records/item/review']) {
    await assert.rejects(documentWorkspaceResponse(`/document-workspaces/${path}`, 'POST', repo, query({})), error => error.status === 503 && error.code === 'nextcloud_required')
  }
})
