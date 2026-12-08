import sax from 'sax'

export const MAX_LOGO_BYTES = 262144
export const DEFAULT_LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><title>Example company</title><rect width="64" height="64" rx="16" fill="#006d8f"/><path d="M16 43 29 18h6l13 25h-9l-7-15-7 15z" fill="#fff"/><circle cx="46" cy="18" r="5" fill="#a6e3dd"/></svg>'
const SVG_NS = 'http://www.w3.org/2000/svg'
const SVG_ELEMENTS = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title', 'desc', 'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask'])
const SVG_ATTRIBUTES = new Set(['id', 'viewBox', 'width', 'height', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points', 'transform', 'fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'opacity', 'color', 'preserveAspectRatio', 'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'fx', 'fy', 'fr', 'clip-path', 'clip-rule', 'clipPathUnits', 'mask', 'maskUnits', 'maskContentUnits', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'letter-spacing', 'dx', 'dy', 'rotate', 'vector-effect'])
const SVG_STYLE_ATTRIBUTES = new Set(['fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'opacity', 'color', 'stop-color', 'stop-opacity', 'clip-path', 'clip-rule', 'mask', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'letter-spacing', 'vector-effect'])
const textBytes = value => new TextEncoder().encode(value).length
function invalid(message) { throw new Error(message) }
const xmlText = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const xmlAttribute = value => xmlText(value).replaceAll('"', '&quot;')

/** Enforce the same passive value boundary for stored attributes and imported style values. */
function validateSvgAttributeValue(value) {
  if (value.length > 200000 || /[\\<>@]|[a-z][a-z0-9+.-]*\s*:/i.test(value) || (/url\s*\(/i.test(value) && !/^url\(#[A-Za-z_][\w.-]*\)$/.test(value))) invalid('SVG logos cannot reference external content or CSS.')
}

/** Read the small, passive presentation-property subset used by common SVG exporters. */
function presentationStyles(style) {
  const attributes = new Map()
  for (const declaration of style.split(';')) {
    if (!declaration.trim()) continue
    const separator = declaration.indexOf(':')
    const name = declaration.slice(0, separator).trim().toLowerCase()
    const value = declaration.slice(separator + 1).trim()
    if (separator < 1 || !SVG_STYLE_ATTRIBUTES.has(name) || !value || value.length > 4096 || /[!{}]|var\s*\(|expression\s*\(/i.test(value)) invalid('This SVG uses unsupported styling. Export a plain SVG or upload a PNG, JPEG or WebP copy.')
    validateSvgAttributeValue(value)
    attributes.set(name, value)
  }
  return attributes
}

/** Flatten simple local class/inline styles before applying the unchanged storage validator. */
export function prepareLogoSvg(value) {
  try { return validateLogoSvg(value) } catch { /* Editor exports may use safe inline styles. */ }
  if (typeof value !== 'string' || !value.trim() || textBytes(value) > MAX_LOGO_BYTES) invalid('Choose an SVG logo of at most 256 KiB.')
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) invalid('This SVG contains invalid control characters.')
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[/i.test(value)) invalid('SVG logos cannot contain document types, entities or CDATA.')
  const parser = sax.parser(true, { xmlns: true, strictEntities: true })
  const roots = []; const stack = []; const rules = []
  let elements = 0
  parser.onerror = () => invalid('This SVG is not valid XML. Export it as a plain SVG or PNG.')
  parser.onprocessinginstruction = ({ name }) => { if (name !== 'xml' || elements) invalid('SVG processing instructions are not supported.') }
  parser.ondoctype = parser.onsgmldeclaration = () => invalid('SVG document declarations are not supported.')
  parser.onopentag = node => {
    if (++elements > 2500 || stack.length >= 32) invalid('This logo is too complex. Simplify the SVG or use a PNG.')
    if (node.uri !== SVG_NS || node.prefix || (!SVG_ELEMENTS.has(node.name) && node.name !== 'style')) invalid(`SVG element ${node.name} is not supported. Export a plain SVG or PNG.`)
    const element = { name: node.name, attributes: new Map(Object.values(node.attributes).map(attribute => [attribute.name, attribute.value])), children: [] }
    ;(stack.length ? stack.at(-1).children : roots).push(element)
    stack.push(element)
  }
  parser.ontext = text => { if (stack.length) stack.at(-1).children.push(text); else if (text.trim()) invalid('The logo must have one SVG root.') }
  parser.onclosetag = () => {
    const element = stack.pop()
    if (element.name !== 'style') return
    if ([...element.attributes].some(([name, content]) => name !== 'type' || content !== 'text/css') || element.children.some(child => typeof child !== 'string')) invalid('This SVG uses an unsupported stylesheet. Export a plain SVG or PNG.')
    let remaining = element.children.join('').replace(/\/\*[\s\S]*?\*\//g, ' ').trim()
    while (remaining) {
      const rule = /^([^{}]+)\{([^{}]*)\}\s*/.exec(remaining)
      if (!rule || rules.length >= 256) invalid('This SVG uses an unsupported stylesheet. Export a plain SVG or PNG.')
      const selectors = rule[1].split(',').map(selector => selector.trim())
      if (selectors.length > 16 || selectors.some(selector => !/^\.[A-Za-z_][\w-]*$/.test(selector))) invalid('Only simple SVG class styles can be converted. Export a plain SVG or upload a PNG, JPEG or WebP copy.')
      rules.push({ classes: selectors.map(selector => selector.slice(1)), attributes: presentationStyles(rule[2]) })
      remaining = remaining.slice(rule[0].length).trim()
    }
  }
  parser.write(value.trim()).close()
  if (roots.length !== 1 || roots[0].name !== 'svg') invalid('The logo must have one SVG root.')
  const output = []; let bytes = 0
  function append(text) {
    bytes += textBytes(text)
    if (bytes > MAX_LOGO_BYTES) invalid('The plain SVG is larger than 256 KiB. Upload a PNG, JPEG or WebP copy.')
    output.push(text)
  }
  function write(element) {
    if (typeof element === 'string') { append(xmlText(element)); return }
    if (element.name === 'style') return
    const attributes = element.attributes
    const classes = new Set((attributes.get('class') || '').split(/\s+/))
    for (const rule of rules) if (rule.classes.some(name => classes.has(name))) {
      for (const [name, content] of rule.attributes) attributes.set(name, content)
    }
    // Inline declarations win over class rules; class rules win over presentation attributes.
    if (attributes.has('style')) for (const [name, content] of presentationStyles(attributes.get('style'))) attributes.set(name, content)
    attributes.delete('style'); attributes.delete('class')
    for (const name of attributes.keys()) if (/^data-[a-z][\w-]*$/i.test(name)) attributes.delete(name)
    if (element.name === 'svg') {
      if (['1.0', '1.1', '2.0'].includes(attributes.get('version'))) attributes.delete('version')
      for (const name of attributes.keys()) if (name.startsWith('xmlns:')) attributes.delete(name)
    }
    append(`<${element.name}${[...attributes].map(([name, content]) => ` ${name}="${xmlAttribute(content)}"`).join('')}>`)
    element.children.forEach(write)
    append(`</${element.name}>`)
  }
  write(roots[0])
  // No converted SVG reaches the image decoder unless it meets the strict API contract.
  return validateLogoSvg(output.join(''))
}

/** Accept a bounded, passive SVG. External content and executable markup are rejected. */
export function validateLogoSvg(value) {
  if (typeof value !== 'string' || !value.trim() || textBytes(value) > MAX_LOGO_BYTES || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) invalid('Choose an SVG logo of at most 256 KiB.')
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[/i.test(value)) invalid('SVG logos cannot contain document types, entities or CDATA.')
  const parser = sax.parser(true, { xmlns: true, strictEntities: true })
  let elements = 0; let depth = 0; let roots = 0
  parser.onerror = () => invalid('This SVG is not valid XML. Export it as a plain SVG or PNG.')
  parser.onprocessinginstruction = ({ name }) => { if (name !== 'xml' || elements) invalid('SVG processing instructions are not supported.') }
  parser.ondoctype = parser.onsgmldeclaration = () => invalid('SVG document declarations are not supported.')
  parser.onopentag = node => {
    if (++elements > 2500 || ++depth > 32) invalid('This logo is too complex. Simplify the SVG or use a PNG.')
    if (depth === 1) { roots++; if (roots > 1 || node.name !== 'svg') invalid('The logo must have one SVG root.') }
    if (node.uri !== SVG_NS || node.prefix || !SVG_ELEMENTS.has(node.name) || (node.name === 'svg' && depth !== 1)) invalid(`SVG element ${node.name} is not supported. Export a plain SVG or PNG.`)
    for (const attr of Object.values(node.attributes)) {
      if (attr.name === 'xmlns' && depth === 1 && attr.value === SVG_NS) continue
      if (attr.prefix || !SVG_ATTRIBUTES.has(attr.name) || attr.value.length > 200000) invalid(`SVG attribute ${attr.name} is not supported. Export a plain SVG or PNG.`)
      // Only local gradient/clip references are accepted. CSS escapes and URL schemes are not.
      validateSvgAttributeValue(attr.value)
    }
  }
  parser.onclosetag = () => { depth-- }
  try { parser.write(value.trim()).close() } catch (error) { invalid(error.message) }
  if (!elements || roots !== 1 || depth !== 0) invalid('Choose a complete SVG image.')
  return value.trim()
}

/** Validate a small PNG by signature and IHDR dimensions before browser decoding. */
function validatePng(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 || value.length > Math.ceil(MAX_LOGO_BYTES / 3) * 4) invalid('Choose a PNG logo of at most 256 KiB.')
  let binary
  try { binary = atob(value) } catch { invalid('The PNG data is not valid base64.') }
  if (binary.length < 33 || binary.length > MAX_LOGO_BYTES || binary.slice(0, 8) !== '\x89PNG\r\n\x1a\n' || binary.slice(12, 16) !== 'IHDR') invalid('The uploaded file is not a PNG image.')
  const bytes = Uint8Array.from(binary.slice(16, 24), char => char.charCodeAt(0))
  const dimensions = new DataView(bytes.buffer)
  if (![dimensions.getUint32(0), dimensions.getUint32(4)].every(n => n > 0 && n <= 4096)) invalid('The logo must be at most 4096 × 4096 pixels.')
  return value
}

/** Normalize workspace branding, keeping unknown URLs or HTML out of the stored value. */
export function normalizeBranding(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['companyName', 'logo'].includes(key))) invalid('Company appearance needs a company name and an optional logo.')
  const companyName = value.companyName ?? ''
  if (typeof companyName !== 'string' || [...companyName].length > 120 || /[\u0000-\u001f]/.test(companyName)) invalid('The company name must be at most 120 characters.')
  if (value.logo === undefined || value.logo === null) return { companyName: companyName.trim(), logo: null }
  const logo = value.logo
  if (!logo || typeof logo !== 'object' || Array.isArray(logo) || Object.keys(logo).some(key => !['fileName', 'mimeType', 'content'].includes(key))) invalid('Choose an SVG or PNG logo.')
  if (typeof logo.fileName !== 'string' || !logo.fileName.trim() || [...logo.fileName].length > 180 || /[\\/\u0000-\u001f]/.test(logo.fileName)) invalid('Choose a logo with a simple file name.')
  if (!['image/svg+xml', 'image/png'].includes(logo.mimeType)) invalid('Choose an SVG or PNG logo.')
  return { companyName: companyName.trim(), logo: { fileName: logo.fileName.trim(), mimeType: logo.mimeType, content: logo.mimeType === 'image/svg+xml' ? validateLogoSvg(logo.content) : validatePng(logo.content) } }
}

/** Render uploaded SVGs as images, never insert their markup into the page DOM. */
export function brandingLogoUrl(branding) {
  const logo = branding?.logo
  if (logo?.mimeType === 'image/png' && typeof logo.content === 'string') return `data:image/png;base64,${logo.content}`
  const svg = logo?.mimeType === 'image/svg+xml' ? logo.content : DEFAULT_LOGO_SVG
  const bytes = new TextEncoder().encode(svg || DEFAULT_LOGO_SVG)
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte)
  return `data:image/svg+xml;base64,${btoa(binary)}`
}
