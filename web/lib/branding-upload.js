import { MAX_LOGO_BYTES, brandingLogoUrl, normalizeBranding, prepareLogoSvg } from '../../shared/branding.js'

export const MAX_LOGO_UPLOAD_BYTES = 5 * 1024 * 1024
const MAX_IMAGE_DIMENSION = 4096
const MAX_CONVERTED_DIMENSION = 1024
const ACCEPTED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])

/** Encode bounded bytes without overflowing the call stack on a larger image. */
function encodeBytes(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** Identify supported raster bytes independently of a misleading extension or MIME label. */
function rasterType(bytes) {
  const signature = String.fromCharCode(...bytes.slice(0, 12))
  if (signature.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** Reject unbounded PNG dimensions before the browser allocates decoded pixels. */
function checkPngDimensions(bytes) {
  if (bytes.length < 33 || String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR') throw new Error('The uploaded file is not a complete PNG image.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (![view.getUint32(16), view.getUint32(20)].every(size => size > 0 && size <= MAX_IMAGE_DIMENSION)) throw new Error('Choose a logo of at most 4096 × 4096 pixels.')
}

/** Decode the actual local image before accepting a preview or touching saved settings. */
export function decodeLogoImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const timer = setTimeout(() => finish(new Error('The image could not be opened in time. Export a smaller PNG and try again.')), 10000)
    function finish(error) {
      clearTimeout(timer)
      image.onload = null
      image.onerror = null
      if (error) { image.src = ''; reject(error) }
      else resolve(image)
    }
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) finish(new Error('This image has no visible dimensions. Export a PNG and try again.'))
      else if (image.naturalWidth > MAX_IMAGE_DIMENSION || image.naturalHeight > MAX_IMAGE_DIMENSION) finish(new Error('Choose a logo of at most 4096 × 4096 pixels.'))
      else finish()
    }
    image.onerror = () => finish(new Error('This file cannot be displayed as an image. Export a new PNG, JPEG, WebP or plain SVG and try again.'))
    image.src = url
  })
}

/** Convert raster artwork to a compact PNG while preserving transparency and aspect ratio. */
export async function compactLogoPng(image, createCanvas = () => document.createElement('canvas')) {
  let scale = Math.min(1, MAX_CONVERTED_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight))
  for (let attempt = 0; attempt < 6; attempt++) {
    const canvas = createCanvas()
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser could not prepare the image. Upload a PNG smaller than 256 KiB instead.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    // Release the backing pixels before another attempt.
    canvas.width = 0
    canvas.height = 0
    if (!blob) throw new Error('The image could not be converted. Export a PNG smaller than 256 KiB and try again.')
    if (blob.size <= MAX_LOGO_BYTES) return encodeBytes(new Uint8Array(await blob.arrayBuffer()))
    scale *= 0.7
  }
  throw new Error('The logo is still too large. Export a simpler PNG smaller than 256 KiB and try again.')
}

/** Prepare local upload bytes only; the stored value remains strict passive SVG or PNG. */
export async function prepareLogoUpload(file, { decode = decodeLogoImage, convert = compactLogoPng } = {}) {
  if (!file || !file.size) throw new Error('Choose a nonempty image file.')
  if (file.size > MAX_LOGO_UPLOAD_BYTES) throw new Error('Choose an image smaller than 5 MiB. SVG files must be smaller than 256 KiB.')
  if (typeof file.name !== 'string' || !file.name.trim() || [...file.name].length > 180 || /[\\/\u0000-\u001f]/.test(file.name)) throw new Error('Choose a logo with a simple file name of at most 180 characters.')
  const fileName = file.name.trim()
  let bytes
  try { bytes = new Uint8Array(await file.arrayBuffer()) }
  catch { throw new Error('The selected file could not be read. Choose it again, or save a local copy first.') }
  if (!bytes.length || bytes.length > MAX_LOGO_UPLOAD_BYTES) throw new Error('The selected image is empty or larger than 5 MiB.')
  const type = rasterType(bytes)
  let logo
  let note = ''
  if (type) {
    if (type === 'image/png') checkPngDimensions(bytes)
    const image = await decode(`data:${type};base64,${encodeBytes(bytes)}`)
    if (type === 'image/png' && bytes.length <= MAX_LOGO_BYTES) logo = { fileName, mimeType: type, content: encodeBytes(bytes) }
    else {
      const content = await convert(image)
      const baseName = fileName.replace(/\.[^.]+$/, '') || 'company-logo'
      logo = { fileName: `${[...baseName].slice(0, 176).join('')}.png`, mimeType: 'image/png', content }
      note = 'Prepared as a compact PNG. The original file is unchanged.'
    }
  } else if (/\.svg$/i.test(fileName) || file.type === 'image/svg+xml') {
    if (bytes.length > MAX_LOGO_BYTES) throw new Error('Choose an SVG smaller than 256 KiB, or export the artwork as a PNG, JPEG or WebP.')
    let content
    try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    catch { throw new Error('This SVG is not UTF-8 text. Export a plain SVG or PNG and try again.') }
    const prepared = prepareLogoSvg(content)
    logo = { fileName, mimeType: 'image/svg+xml', content: prepared }
    await decode(brandingLogoUrl({ logo }))
    if (prepared !== content.trim()) note = 'Converted SVG styling to plain vector artwork. The original file is unchanged.'
  } else {
    const advertisedImage = ACCEPTED_TYPES.has(file.type) || /\.(svg|png|jpe?g|webp)$/i.test(fileName)
    throw new Error(advertisedImage ? 'The file contents do not match a supported image. Export a new PNG, JPEG, WebP or plain SVG.' : 'Choose an SVG, PNG, JPEG or WebP image.')
  }
  logo = normalizeBranding({ companyName: '', logo }).logo
  // Recheck converted PNG bytes, rather than assuming a conversion produced a usable file.
  if (note && logo.mimeType === 'image/png') await decode(brandingLogoUrl({ logo }))
  return { logo, note }
}

/** Save only branding, then verify the persisted value before reporting success. */
export async function saveWorkspaceBranding(value, request, signal) {
  const branding = normalizeBranding(value)
  await request('/settings', { method: 'PUT', body: { branding }, signal })
  if (signal?.aborted) throw new DOMException('The appearance save was interrupted.', 'AbortError')
  let result
  try { result = await request('/settings', { signal }) }
  catch (error) {
    if (signal?.aborted) throw error
    throw new Error('The server accepted the save, but it could not be checked. Reload Settings to confirm the appearance before saving again.')
  }
  let saved
  try { saved = normalizeBranding(result.settings?.branding) }
  catch { throw new Error('The saved appearance could not be read back. Reload Settings and review it before saving again.') }
  if (JSON.stringify(saved) !== JSON.stringify(branding)) throw new Error('The saved appearance changed before it could be confirmed. Reload Settings and review it before saving again.')
  return { ...result, settings: { ...result.settings, branding: saved } }
}
