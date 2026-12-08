/** Fixed, local SVG symbols. Stored records select IDs, never supply SVG markup. */
export const MARKER_ICONS = Object.freeze([
  { id: 'defence', label: 'Defence', path: 'M12 3 20 6v5c0 4.7-3.1 8-8 10-4.9-2-8-5.3-8-10V6l8-3Z M9 12l2 2 4-5' },
  { id: 'dual-use', label: 'Dual use', path: 'M12 3 20 6v5c0 4.7-3.1 8-8 10-4.9-2-8-5.3-8-10V6l8-3Z M12 7v10 M8 10h8 M8 14h8' },
  { id: 'customer', label: 'Customer', path: 'M9 7a3 3 0 1 0 6 0 3 3 0 0 0-6 0 M4 20v-2a6 6 0 0 1 10-4 M16 17l2 2 4-5' },
  { id: 'satellite', label: 'Satellite', path: 'm9 8 7 7-5 5-7-7 5-5Z m5-5 7 7-3 3-7-7 3-3Z M4 3l3 3-3 3-3-3 3-3Z M16 15l4 4 M17 8h-1 M21 5v4 M18 2h4 M9 20l-3 2' },
  { id: 'data', label: 'Data', path: 'M4 6c0-2 16-2 16 0s-16 2-16 0Z M4 6v12c0 2 16 2 16 0V6 M4 12c0 2 16 2 16 0' },
  { id: 'climate', label: 'Climate', path: 'M19 3C10 2 4 6 4 12a6 6 0 0 0 6 6c6 0 10-6 9-15Z M5 21 15 10 M9 17v-6 M10 16h6' },
  { id: 'radar', label: 'Radar', path: 'M21 12a9 9 0 1 1-9-9 M17 12a5 5 0 1 1-5-5 M12 12 20 4 M12 11v2 M11 12h2' },
  { id: 'navigation', label: 'Navigation', path: 'm12 2 8 19-8-5-8 5 8-19Z M12 2v14' },
  { id: 'maritime', label: 'Maritime', path: 'M6 13V6h12v7 M10 6V3h4v3 M2 13l10-4 10 4-3 6 M2 21c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2 M3 14l2 5' },
  { id: 'aviation', label: 'Aviation', path: 'm10 3 2-1 2 1 1 6 7 5v2l-7-2v5l2 2v1l-5-1-5 1v-1l2-2v-5l-7 2v-2l7-5 1-6Z' },
  { id: 'research', label: 'Research', path: 'M9 3h6 M10 3v6L4 19c-.6 1 .1 2 1.2 2h13.6c1.1 0 1.8-1 1.2-2L14 9V3 M7 14h10 M9 18h1 M14 16h1' },
  { id: 'university', label: 'University', path: 'm2 8 10-5 10 5-10 5L2 8Z M6 10v7c4 3 8 3 12 0v-7 M22 8v9 M20 19h3' },
  { id: 'government', label: 'Government', path: 'm3 8 9-5 9 5H3Z M5 10v8 M10 10v8 M14 10v8 M19 10v8 M3 18h18 M2 21h20' },
  { id: 'investor', label: 'Investor', path: 'M3 21h18 M5 18v-5h3v5 M11 18V9h3v9 M17 18V5h3v13 M4 8l5-3 4 1 7-4 M16 2h4v4' },
  { id: 'supplier', label: 'Supplier', path: 'M2 5h12v12H2V5Z M14 9h4l4 4v4h-8 M18 9v4h4 M4 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0 M16 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0' },
  { id: 'partner', label: 'Partner', path: 'M3 8h4l3-3 4 1 3-1 4 4-4 8-3 3-4-1-7-7V8Z M7 8l4 5 3-3 6 5 M10 19l2-3 M14 20l2-3 M2 7v7 M22 7v7' },
  { id: 'manufacturing', label: 'Manufacturing', path: 'M3 21V10l6 3V7l6 6V3h4v10l2 2v6H3Z M7 17h1 M12 17h1 M17 17h1' },
  { id: 'software', label: 'Software', path: 'M3 4h18v16H3V4Z M3 8h18 M8 11l-3 3 3 3 M16 11l3 3-3 3 M13 11l-2 6' },
  { id: 'hardware', label: 'Hardware', path: 'M6 6h12v12H6V6Z M9 9h6v6H9V9Z M9 2v4 M15 2v4 M9 18v4 M15 18v4 M2 9h4 M2 15h4 M18 9h4 M18 15h4' },
  { id: 'energy', label: 'Energy', path: 'm13 2-9 12h7l-1 8 10-13h-7l1-7Z' },
])

/** Dark outlines make yellow and white choices readable on light and dark maps. */
export const MARKER_COLORS = Object.freeze([
  { id: 'red', label: 'Red', background: '#c72f3a', foreground: '#ffffff', border: '#a11f29' },
  { id: 'green', label: 'Green', background: '#18794e', foreground: '#ffffff', border: '#105c39' },
  { id: 'yellow', label: 'Yellow', background: '#f4c430', foreground: '#17202b', border: '#806500' },
  { id: 'black', label: 'Black', background: '#20242c', foreground: '#ffffff', border: '#20242c' },
  { id: 'white', label: 'White', background: '#ffffff', foreground: '#26323f', border: '#536579' },
  { id: 'blue', label: 'Blue', background: '#0868ac', foreground: '#ffffff', border: '#04558c' },
  { id: 'purple', label: 'Purple', background: '#7e3bb5', foreground: '#ffffff', border: '#632b91' },
  { id: 'orange', label: 'Orange', background: '#bd4c00', foreground: '#ffffff', border: '#8f3900' },
])

export const MAP_ICON_OPTIONS = Object.freeze(MARKER_ICONS.map(({ id, label }) => ({ id, label })))
export const MAP_COLOR_OPTIONS = Object.freeze(MARKER_COLORS.map(({ id, label }) => ({ id, label })))

const icons = new Map(MARKER_ICONS.map(icon => [icon.id, icon]))
const colors = new Map(MARKER_COLORS.map(color => [color.id, color]))

/** Choose the higher-contrast glyph when a symbol keeps its automatic role colour. */
function automaticForeground(background) {
  const channels = background.slice(1).match(/.{2}/g).map(value => parseInt(value, 16) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
  const luminance = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722
  return (luminance + .05) / .05 > 1.05 / (luminance + .05) ? '#000000' : '#ffffff'
}

/** Return fixed SVG only for an allowlisted icon; user text never enters markup. */
export function markerIconSvg(id) {
  const icon = icons.get(id)
  return icon ? `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${icon.path}"/></svg>` : ''
}

/** Resolve a location override before its stakeholder, retaining automatic defaults. */
export function markerAppearance(record, site, fallbackColor = '#728694') {
  const icon = icons.get(site?.data?.mapIcon) || icons.get(record?.data?.mapIcon)
  const color = colors.get(site?.data?.mapColor) || colors.get(record?.data?.mapColor)
  // Only a fixed hex colour from the caller is usable as an automatic role colour.
  const automatic = /^#[\da-f]{6}$/i.test(fallbackColor) ? fallbackColor : '#728694'
  return {
    iconId: icon?.id || '', iconLabel: icon?.label || 'Automatic marker',
    colorId: color?.id || '', colorLabel: color?.label || 'Relationship colour',
    background: color?.background || automatic,
    foreground: color?.foreground || automaticForeground(automatic), border: color?.border || automatic,
    custom: Boolean(icon || color),
  }
}

/** Build safe Leaflet badge markup from allowlisted IDs and validated role colours. */
export function markerBadgeHtml(appearance, selected = false) {
  const fixed = markerAppearance({ data: { mapIcon: appearance.iconId, mapColor: appearance.colorId } }, null, appearance.background)
  const classes = ['vansor-map-pin', fixed.custom ? 'symbol-pin' : '', selected ? 'selected-pin' : ''].filter(Boolean).join(' ')
  const symbol = markerIconSvg(fixed.iconId) || '<span class="marker-centre-dot"></span>'
  return `<span class="${classes}" style="--pin-color:${fixed.background};--pin-ink:${fixed.foreground};--pin-border:${fixed.border}">${symbol}</span>`
}

/** Export a reusable, self-contained coloured SVG badge for the selected symbol. */
export function downloadMarkerSvg(iconId, colorId = 'blue', automaticColor = '#0868ac') {
  const icon = icons.get(iconId)
  if (!icon) return ''
  const color = markerAppearance({ data: { mapIcon: iconId, mapColor: colorId } }, null, automaticColor)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" role="img" aria-label="${icon.label}, ${color.colorLabel}"><circle cx="18" cy="18" r="17" fill="${color.background}" stroke="${color.border}" stroke-width="1.5"/><g transform="translate(6 6)" fill="none" stroke="${color.foreground}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${icon.path}"/></g></svg>\n`
}
