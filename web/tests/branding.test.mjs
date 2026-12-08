import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_LOGO_SVG, MAX_LOGO_BYTES, brandingLogoUrl, normalizeBranding, validateLogoSvg } from '../../shared/branding.js'
const svgLogo = content => ({ companyName: '  Example company  ', logo: { fileName: 'company.svg', mimeType: 'image/svg+xml', content } })

test('company appearance preserves vector artwork and uses an image URL', () => {
  const saved = normalizeBranding(svgLogo(DEFAULT_LOGO_SVG))
  assert.equal(saved.companyName, 'Example company')
  assert.equal(saved.logo.content, DEFAULT_LOGO_SVG)
  assert.match(brandingLogoUrl(saved), /^data:image\/svg\+xml;base64,/)
  assert.equal(atob(brandingLogoUrl(saved).split(',')[1]), DEFAULT_LOGO_SVG)
  assert.deepEqual(normalizeBranding({ companyName: '', logo: null }), { companyName: '', logo: null })
})

test('logo validation rejects executable markup, external resources and malformed XML', () => {
  const examples = [
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><p>bad</p></foreignObject></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.invalid/logo.png"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><path style="fill:red"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><path fill="url(https://example.invalid/x)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><path fill="url(&#106;avascript:evil)"/></svg>',
    '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///not-read">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>',
    '<?xml-stylesheet href="https://example.invalid/x"?><svg xmlns="http://www.w3.org/2000/svg"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"><g></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"/><svg xmlns="http://www.w3.org/2000/svg"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"><svg/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg">' + '<g>'.repeat(33) + '</g>'.repeat(33) + '</svg>',
    DEFAULT_LOGO_SVG + ' '.repeat(MAX_LOGO_BYTES),
  ]
  for (const value of examples) assert.throws(() => normalizeBranding(svgLogo(value)), Error, value.slice(0, 100))
})

test('passive gradients are allowed but other image formats and oversized PNG dimensions are rejected', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="brand"><stop offset="0" stop-color="#006d8f"/><stop offset="1" stop-color="#fff"/></linearGradient></defs><rect width="64" height="64" fill="url(#brand)"/></svg>'
  assert.equal(validateLogoSvg(svg), svg)
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aIOMAAAAASUVORK5CYII='
  assert.equal(normalizeBranding({ companyName: 'Example', logo: { fileName: 'small.png', mimeType: 'image/png', content: png } }).logo.content, png)
  const huge = Buffer.from(png, 'base64'); huge.writeUInt32BE(50000, 16)
  for (const logo of [{ fileName: 'big.png', mimeType: 'image/png', content: huge.toString('base64') }, { fileName: '../x.svg', mimeType: 'image/svg+xml', content: svg }, { fileName: 'logo.html', mimeType: 'text/html', content: svg }]) assert.throws(() => normalizeBranding({ companyName: 'Example', logo }))
  assert.throws(() => normalizeBranding({ companyName: 'x', logo: null, externalUrl: 'https://example.invalid' }))
})
