import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { verifyArchive } from '../fetch-review-addons.mjs'

test('review addons pin official release URLs, versions and complete archive hashes', () => {
  const manifest = JSON.parse(readFileSync(new URL('../review-addons.json', import.meta.url), 'utf8'))
  assert.deepEqual(manifest.map(item => [item.id, item.version]), [['calendar', '6.7.1'], ['deck', '1.19.0']])
  for (const addon of manifest) {
    assert.equal(addon.url, `https://github.com/nextcloud-releases/${addon.id}/releases/download/v${addon.version}/${addon.id}-v${addon.version}.tar.gz`)
    assert.match(addon.sha256, /^[0-9a-f]{64}$/)
  }
})

test('altered archive bytes are rejected instead of being extracted', () => {
  const addon = { id: 'fixture', version: '1', sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' }
  assert.equal(verifyArchive(Buffer.from('hello'), addon), addon.sha256)
  assert.throws(() => verifyArchive(Buffer.from('hell0'), addon), /SHA-256 did not match/)
})

test('both review images stage addons before startup without changing the app package', () => {
  for (const name of ['Dockerfile', 'railway.Dockerfile']) {
    const source = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')
    assert.ok(source.includes('RUN node fetch-review-addons.mjs --output /addons'))
    assert.ok(source.includes('COPY --from=review-addons /addons /opt/vansor-review-addons'))
    assert.ok(source.includes('/docker-entrypoint-hooks.d/before-starting/10-review-addons.sh'))
    assert.ok(!source.split('\n').some(line => line.startsWith('ENTRYPOINT')))
  }
})
