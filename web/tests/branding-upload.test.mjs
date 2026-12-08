import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_LOGO_SVG, MAX_LOGO_BYTES, normalizeBranding, prepareLogoSvg, validateLogoSvg } from '../../shared/branding.js'
import { MAX_LOGO_UPLOAD_BYTES, compactLogoPng, prepareLogoUpload, saveWorkspaceBranding } from '../lib/branding-upload.js'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='
const ns = 'xmlns="http://www.w3.org/2000/svg"'
const decoded = { naturalWidth: 640, naturalHeight: 320 }
const decode = async () => decoded
const appearance = () => ({ companyName: 'Example', logo: { fileName: 'example.svg', mimeType: 'image/svg+xml', content: DEFAULT_LOGO_SVG } })

/** Return a browser-like File without requiring a DOM or any real company asset. */
function file(name, content, type = '') {
  return new File([content], name, { type })
}

test('editor class styles and labels become passive attributes without changing artwork', () => {
  const original = `<?xml version="1.0"?><svg ${ns} viewBox="0 0 32 24"><defs><style>.art{fill:#151515}</style></defs><g id="layer" data-name="Example layer"><polygon class="art" points="2,2 14,2 8,14"/><polygon class="art" points="16,10 30,10 23,22"/></g></svg>`
  assert.throws(() => validateLogoSvg(original), /style/)
  const prepared = prepareLogoSvg(original)
  assert.doesNotMatch(prepared, /<style|class=|data-name=/)
  assert.match(prepared, /points="2,2 14,2 8,14" fill="#151515"/)
  assert.match(prepared, /points="16,10 30,10 23,22" fill="#151515"/)
  assert.match(prepared, /viewBox="0 0 32 24"/)
  assert.equal(validateLogoSvg(prepared), prepared)
  assert.equal(prepareLogoSvg(DEFAULT_LOGO_SVG), DEFAULT_LOGO_SVG, 'plain vector content stays unchanged')
})

test('SVG conversion preserves CSS source order, inline precedence, gradients and text escaping', () => {
  const prepared = prepareLogoSvg(`<svg ${ns} version="1.1"><defs><style type="text/css">.later, .first {fill:red;stroke:#fff}.first{fill:blue}</style><linearGradient id="shade"><stop offset="0" stop-color="#fff"/></linearGradient></defs><g style="opacity: .5"><path class="first later" fill="yellow" style="fill:url(#shade);stroke-width:2" d="M0 0L8 8"/><text class="later">A &amp; B</text></g></svg>`)
  assert.match(prepared, /<g opacity=".5">/)
  assert.match(prepared, /fill="url\(#shade\)"/)
  assert.match(prepared, /stroke-width="2"/)
  assert.match(prepared, /<text fill="red" stroke="#fff">A &amp; B<\/text>/)
  assert.doesNotMatch(prepared, /version=|class=|style=/)
})

test('SVG conversion rejects active markup and unsupported CSS before image decoding', async () => {
  const payloads = [
    `<svg ${ns}><script>alert(1)</script></svg>`,
    `<svg ${ns} onload="alert(1)"/>`,
    `<svg ${ns}><foreignObject/></svg>`,
    `<svg ${ns}><image href="https://example.invalid/logo.png"/></svg>`,
    `<svg ${ns}><style>.art{fill:url(https://example.invalid/logo)}</style><path class="art"/></svg>`,
    `<svg ${ns}><style>.unused{fill:url(javascript:alert(1))}</style></svg>`,
    `<svg ${ns}><style>@import url(https://example.invalid/style);</style></svg>`,
    `<svg ${ns}><style>.art:hover{fill:red}</style></svg>`,
    `<svg ${ns}><style>.art{fill:var(--private)}</style></svg>`,
    `<svg ${ns}><style>.art{fill:r\\65 d}</style></svg>`,
    `<svg ${ns}><path style="fill:red!important"/></svg>`,
    `<svg ${ns}><path style="filter:url(#blur)"/></svg>`,
    `<svg ${ns}><style><script/></style></svg>`,
    `<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///not-read">]><svg ${ns}>&x;</svg>`,
    `<?xml-stylesheet href="https://example.invalid/x"?><svg ${ns}/>`,
    `<svg ${ns}><![CDATA[<script/>]]></svg>`,
    `<svg ${ns}><g style="fill:red"></svg>`,
    `<svg ${ns}/><svg ${ns}/>`,
    `<svg ${ns}>${'<g>'.repeat(33)}${'</g>'.repeat(33)}</svg>`,
  ]
  for (const payload of payloads) {
    await assert.rejects(prepareLogoUpload(file('example.svg', payload), { decode: () => assert.fail('unsafe SVG reached the image decoder') }), Error)
  }
  const expansion = `<svg ${ns}><style>.art{font-family:${'a'.repeat(4000)}}</style>${'<text class="art">x</text>'.repeat(100)}</svg>`
  assert.throws(() => prepareLogoSvg(expansion), /larger than 256 KiB/)
})

test('PNG uploads and normalized SVGs are decoded before they are accepted', async () => {
  const calls = []
  const readImage = async url => { calls.push(url); return decoded }
  const ready = await prepareLogoUpload(file('example.PNG', Buffer.from(png, 'base64'), 'application/octet-stream'), { decode: readImage })
  assert.equal(ready.logo.content, png)
  assert.equal(ready.logo.mimeType, 'image/png')
  const vector = await prepareLogoUpload(file('example.svg', `<svg ${ns} viewBox="0 0 16 16"><path style="fill:red" d="M0 0L16 0L8 16Z"/></svg>`), { decode: readImage })
  assert.match(vector.note, /plain vector/)
  assert.match(vector.logo.content, /fill="red"/)
  assert.equal(calls.length, 2)
  assert.match(calls[0], /^data:image\/png;base64,/)
  assert.match(calls[1], /^data:image\/svg\+xml;base64,/)
  await assert.rejects(prepareLogoUpload(file('broken.png', Buffer.from(png, 'base64')), { decode: async () => { throw new Error('Cannot decode image') } }), /Cannot decode/)
})

test('JPEG, WebP and large PNG uploads convert to the existing bounded PNG contract', async () => {
  const inputs = [
    ['image.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), 'image/jpeg'],
    ['image.webp', Buffer.from('RIFF1234WEBPfake'), 'image/webp'],
    ['image.png', Buffer.concat([Buffer.from(png, 'base64'), Buffer.alloc(MAX_LOGO_BYTES)]), 'image/png'],
  ]
  for (const [name, content, mime] of inputs) {
    const calls = []; let conversions = 0
    const result = await prepareLogoUpload(file(name, content), {
      decode: async url => { calls.push(url); return decoded },
      convert: async image => { assert.equal(image, decoded); conversions++; return png },
    })
    assert.equal(result.logo.fileName, 'image.png')
    assert.equal(result.logo.mimeType, 'image/png')
    assert.equal(result.logo.content, png)
    assert.match(result.note, /original file is unchanged/)
    assert.match(calls[0], new RegExp(`^data:${mime};base64,`))
    assert.match(calls[1], /^data:image\/png;base64,/)
    assert.equal(conversions, 1)
    assert.deepEqual(normalizeBranding({ companyName: '', logo: result.logo }).logo, result.logo)
  }
})

test('oversized, unreadable, disguised and oversized-dimension uploads fail before saving', async () => {
  await assert.rejects(prepareLogoUpload({ name: 'large.png', size: MAX_LOGO_UPLOAD_BYTES + 1, arrayBuffer() { assert.fail('oversized file was read') } }), /5 MiB/)
  await assert.rejects(prepareLogoUpload({ name: 'offline.png', size: 10, async arrayBuffer() { throw new Error('Unavailable') } }), /could not be read/)
  await assert.rejects(prepareLogoUpload(file('disguised.png', '<html>not an image</html>')), /contents do not match/)
  await assert.rejects(prepareLogoUpload(file('empty.svg', '')), /nonempty/)
  await assert.rejects(prepareLogoUpload(file('large.svg', 'x'.repeat(MAX_LOGO_BYTES + 1))), /SVG smaller than 256 KiB/)
  await assert.rejects(prepareLogoUpload(file('invalid.svg', Buffer.from([0xff, 0xff]))), /UTF-8/)
  const huge = Buffer.from(png, 'base64'); huge.writeUInt32BE(50000, 16)
  await assert.rejects(prepareLogoUpload(file('huge.png', huge), { decode: () => assert.fail('huge PNG reached decoder') }), /4096/)
})

test('raster conversion preserves aspect ratio, caps dimensions and retries a large PNG', async () => {
  const sizes = []; let attempt = 0
  const result = await compactLogoPng({ naturalWidth: 4096, naturalHeight: 2048 }, () => {
    const canvas = {
      getContext: () => ({ drawImage: (_image, x, y, width, height) => { assert.equal(x + y, 0); sizes.push([width, height]) } }),
      toBlob: callback => callback(new Blob([attempt++ ? Buffer.from(png, 'base64') : Buffer.alloc(MAX_LOGO_BYTES + 1)], { type: 'image/png' })),
    }
    return canvas
  })
  assert.equal(result, png)
  assert.deepEqual(sizes, [[1024, 512], [717, 358]])
})

test('saving updates only branding and reads persisted settings before reporting success', async () => {
  const calls = []; const branding = appearance()
  const request = async (path, options) => {
    calls.push({ path, options })
    return options.method === 'PUT' ? { settings: { branding } } : { settings: { branding, defaultCurrency: 'EUR', staleDays: 42 } }
  }
  const result = await saveWorkspaceBranding(branding, request)
  assert.equal(calls.length, 2)
  assert.equal(calls[0].path, '/settings')
  assert.deepEqual(calls[0].options.body, { branding })
  assert.equal(calls[1].options.method, undefined, 'verification uses a GET')
  assert.equal(result.settings.staleDays, 42, 'fresh unrelated settings are preserved')
})

test('save verification reports conflicts, read failures and cancellation without a second write', async () => {
  for (const observed of [{ settings: {} }, { settings: { branding: { companyName: 'Changed elsewhere', logo: null } } }, new Error('Offline')]) {
    let writes = 0
    const request = async (_path, options) => {
      if (options.method === 'PUT') { writes++; return { settings: { branding: appearance() } } }
      if (observed instanceof Error) throw observed
      return observed
    }
    await assert.rejects(saveWorkspaceBranding(appearance(), request), /Reload Settings/)
    assert.equal(writes, 1)
  }
  const controller = new AbortController(); let calls = 0
  await assert.rejects(saveWorkspaceBranding(appearance(), async () => { calls++; controller.abort(); return {} }, controller.signal), { name: 'AbortError' })
  assert.equal(calls, 1)
  await assert.rejects(saveWorkspaceBranding(appearance(), async () => { throw new Error('Permission denied') }), /Permission denied/)
})
