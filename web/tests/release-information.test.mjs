import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { renderToString } from '@vue/server-renderer'
import { createSSRApp } from 'vue'

const componentUrl = new URL('../components/ReviewView.vue', import.meta.url)
const source = await readFile(componentUrl, 'utf8')
const { descriptor } = parse(source, { filename: componentUrl.pathname })
const compiled = compileScript(descriptor, { id: 'release-information-check', inlineTemplate: true })
// Render the real script/template; only decorative third-party components are stubbed.
const executable = compiled.content
  .replace(/^import NcButton from .+$/m, 'const NcButton = { render: () => null }')
  .replace(/^import Icon from .+$/m, 'const Icon = { render: () => null }')
  .replace(/from (['"])([^'"]+)\1/g, (_, quote, module) => {
    const url = module.startsWith('.') ? new URL(module, componentUrl).href : import.meta.resolve(module)
    return `from ${JSON.stringify(url)}`
  })
const { default: ReviewView } = await import(`data:text/javascript;base64,${Buffer.from(executable).toString('base64')}`)

/** Render release information with the same bootstrap and runtime inputs as the app. */
async function renderRelease(boot, mode = boot.mode) {
  const previousWindow = globalThis.window
  globalThis.window = { VANSOR_CONFIG: { mode } }
  try {
    return await renderToString(createSSRApp(ReviewView, {
      records: [], boot, canEdit: false, busy: false,
    }))
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
}

test('native release disclosure identifies the installed runtime without claiming publication or trust', async () => {
  const html = await renderRelease({
    mode: 'nextcloud', version: '0.1.2',
    readiness: { appStorePublished: null, signedRelease: null, releaseChannel: 'stable' },
  })
  assert.match(html, /<strong>Installed Nextcloud app<\/strong>/)
  assert.match(html, /Release information · 0\.1\.2/)
  assert.match(html, /Running inside Nextcloud with its sessions, permissions and database\./)
  assert.match(html, /https:\/\/apps\.nextcloud\.com\/apps\/vansor_relations/)
  assert.doesNotMatch(html, /Review build|not yet a production|Official distribution still requires|Release status supplied/)
})

test('legacy false readiness flags do not mislabel a native installation as a review build', async () => {
  const html = await renderRelease({
    mode: 'nextcloud', version: '0.1.1',
    readiness: { productionReady: false, signedRelease: false, appStorePublished: false },
  }, 'review')
  assert.match(html, /<strong>Installed Nextcloud app<\/strong>/)
  assert.doesNotMatch(html, /<strong>Standalone review<\/strong>|Review build/)
})

test('standalone mode retains its review identity and unsigned download label regardless of readiness claims', async () => {
  const html = await renderRelease({
    mode: 'review', version: '0.1.2',
    readiness: { productionReady: true, packageUrl: '/downloads/review.tar.gz' },
  }, 'nextcloud')
  assert.match(html, /<strong>Standalone review<\/strong>/)
  assert.match(html, /Standalone review using fictional records and a separate backend\./)
  assert.match(html, /Download unsigned review package/)
  assert.doesNotMatch(html, /<strong>Installed Nextcloud app<\/strong>/)
})
