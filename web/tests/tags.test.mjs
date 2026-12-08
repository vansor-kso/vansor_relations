import test from 'node:test'
import assert from 'node:assert/strict'
import { uniqueTags, hasTag } from '../lib/tags.js'

test('tag spelling survives deduplication and mixed-case imports remain filterable', () => {
  assert.deepEqual(uniqueTags([' Research ', 'research', 'Partner', '', 'Research   partner']), ['Research', 'Partner', 'Research partner'])
  assert.equal(hasTag({ tags: ['PARTNER'] }, 'partner'), true)
  assert.equal(hasTag({ tags: ['Not partner'] }, 'partner'), false)
  assert.equal(hasTag({ tags: [] }, ''), true)
})
