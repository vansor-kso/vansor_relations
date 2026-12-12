<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { initial, roleColor } from '../../lib/model.js'
import { markerAppearance, markerIconSvg } from '../../lib/map/icons.js'
import { shortLabel } from '../../lib/mindmap/model.js'
import { connectionPath, graphBounds, layoutStakeholders, topologyKey, NODE_HEIGHT, NODE_WIDTH } from '../../lib/mindmap/layout.js'

const props = defineProps({ graph: Object, selectedId: String, previewId: String, showLabels: Boolean })
const emit = defineEmits(['select', 'preview', 'leave', 'drag-start'])
const svg = ref(null); const container = ref(null); const positions = ref(new Map())
const view = ref({ x: 0, y: 0, width: 900, height: 600 }); const size = ref({ width: 900, height: 600 })
const moving = ref(false); let resizeObserver; let gesture = null; let ignoreClickUntil = 0
const viewBox = computed(() => `${view.value.x} ${view.value.y} ${view.value.width} ${view.value.height}`)
const percentage = computed(() => Math.round(size.value.width / view.value.width * 100))
const displayNodes = computed(() => props.graph.nodes.map(node => {
  const appearance = markerAppearance(node.record, null, roleColor(node.roles[0]))
  return { ...node, appearance, symbol: markerIconSvg(appearance.iconId) }
}))
const paths = computed(() => {
  const groups = new Map()
  for (const edge of props.graph.edges) {
    const key = [edge.sourceId, edge.targetId].sort().join('\0')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(edge)
  }
  return props.graph.edges.map(edge => {
    const siblings = groups.get([edge.sourceId, edge.targetId].sort().join('\0'))
    return { ...edge, ...connectionPath(positions.value.get(edge.sourceId), positions.value.get(edge.targetId), (siblings.indexOf(edge) - (siblings.length - 1) / 2) * 18) }
  })
})
/** Keep fitting and zooming centred, including when the native detail sidebar changes width. */
function fit() {
  const bounds = graphBounds(positions.value); const ratio = size.value.width / size.value.height
  const width = Math.max(bounds.width, bounds.height * ratio); const height = width / ratio
  view.value = { x: bounds.x + (bounds.width - width) / 2, y: bounds.y + (bounds.height - height) / 2, width, height }
}
function arrange() { positions.value = layoutStakeholders(props.graph.nodes, props.graph.edges); fit() }
function worldPoint(event) {
  const matrix = svg.value?.getScreenCTM()
  return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : { x: 0, y: 0 }
}
function zoom(factor, point = null) {
  const current = view.value; const width = Math.min(Math.max(30000, graphBounds(positions.value).width * 2), Math.max(220, current.width / factor))
  const scale = width / current.width; const anchor = point || { x: current.x + current.width / 2, y: current.y + current.height / 2 }
  view.value = { x: anchor.x - (anchor.x - current.x) * scale, y: anchor.y - (anchor.y - current.y) * scale, width, height: current.height * scale }
}
function wheel(event) { zoom(Math.exp(-Math.max(-180, Math.min(180, event.deltaY)) * 0.003), worldPoint(event)) }
/** Pointer capture supports both touch and mouse without modifying canonical record coordinates. */
/** Position the preview opposite its target so it never covers the card being hovered. */
function previewItem(event, type, id) {
  if (moving.value) return
  const target = event.currentTarget.getBoundingClientRect(); const area = svg.value.getBoundingClientRect()
  emit('preview', { type, id, side: target.x + target.width / 2 > area.x + area.width / 2 ? 'left' : 'right' }, event.type === 'focus')
}
function begin(event, nodeId = '') {
  if (event.button !== 0 || !svg.value) return
  if (!nodeId && event.target.closest?.('[data-mindmap-item]')) return
  const position = nodeId ? positions.value.get(nodeId) : null
  gesture = { nodeId, start: worldPoint(event), clientX: event.clientX, clientY: event.clientY,
    view: { ...view.value }, position: position && { ...position }, scale: svg.value.getScreenCTM()?.a || 1, moved: false }
  svg.value.setPointerCapture(event.pointerId)
  moving.value = true; emit('drag-start')
}
function move(event) {
  if (!gesture) return
  const dx = (event.clientX - gesture.clientX) / gesture.scale; const dy = (event.clientY - gesture.clientY) / gesture.scale
  if (Math.abs(event.clientX - gesture.clientX) + Math.abs(event.clientY - gesture.clientY) > 5) gesture.moved = true
  if (!gesture.moved) return
  if (gesture.nodeId) {
    const next = new Map(positions.value)
    next.set(gesture.nodeId, { x: gesture.position.x + dx, y: gesture.position.y + dy }); positions.value = next
  } else view.value = { ...gesture.view, x: gesture.view.x - dx, y: gesture.view.y - dy }
}
function end(event) {
  if (!gesture) return
  if (!gesture.moved && gesture.nodeId && event?.type === 'pointerup') emit('select', gesture.nodeId)
  if (gesture.moved) emit('leave')
  ignoreClickUntil = Date.now() + 180; gesture = null; moving.value = false
}
function choose(recordId) { if (Date.now() >= ignoreClickUntil) emit('select', recordId) }
function keyboard(event) {
  if (event.target !== svg.value) return
  const step = view.value.width * 0.08
  if (event.key === '+' || event.key === '=') zoom(1.25)
  else if (event.key === '-') zoom(0.8)
  else if (event.key === '0' || event.key === 'Home') fit()
  else if (event.key === 'ArrowLeft') view.value = { ...view.value, x: view.value.x - step }
  else if (event.key === 'ArrowRight') view.value = { ...view.value, x: view.value.x + step }
  else if (event.key === 'ArrowUp') view.value = { ...view.value, y: view.value.y - step }
  else if (event.key === 'ArrowDown') view.value = { ...view.value, y: view.value.y + step }
  else return
  event.preventDefault(); event.stopPropagation()
}
watch(() => topologyKey(props.graph), async () => { await nextTick(); arrange() })
onMounted(() => {
  resizeObserver = new ResizeObserver(entries => {
    const rect = entries[0].contentRect
    // Hiding the primary view must not reset its pan, zoom or arranged positions.
    if (rect.width <= 0 || rect.height <= 0) return
    const previous = size.value; const first = !positions.value.size
    size.value = { width: Math.max(rect.width, 240), height: Math.max(rect.height, 300) }
    if (first) arrange()
    else if (previous.width !== size.value.width || previous.height !== size.value.height) {
      const height = view.value.width * size.value.height / size.value.width
      view.value = { ...view.value, y: view.value.y + (view.value.height - height) / 2, height }
    }
  })
  resizeObserver.observe(container.value)
})
onBeforeUnmount(() => resizeObserver?.disconnect())
defineExpose({ fit, arrange })
</script>

<template>
  <div ref="container" class="mindmap-canvas" :class="{ 'is-moving': moving }">
    <svg ref="svg" class="mindmap-svg" :viewBox="viewBox" role="group" tabindex="0"
      aria-label="Stakeholder network. Drag the background to pan, use zoom controls, and select a person or organisation. Arrow keys pan; plus and minus zoom; Home fits all."
      @pointerdown="begin($event)" @pointermove="move" @pointerup="end" @pointercancel="end" @lostpointercapture="end" @wheel.prevent="wheel" @keydown="keyboard">
      <defs><marker id="mindmap-direction" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="currentColor" stroke-width="1.7" /></marker></defs>
      <g class="mindmap-edges">
        <g v-for="edge in paths" :key="edge.id" data-mindmap-item="edge" role="button" tabindex="0"
          :aria-label="`${edge.sourceName} · ${edge.label} · ${edge.targetName}${edge.derived ? ', from the address book' : ''}`"
          :class="{ 'is-selected': selectedId === edge.recordId && !edge.derived, 'is-previewed': previewId === edge.id, 'is-derived': edge.derived }"
          @mouseenter="previewItem($event, 'edge', edge.id)" @mouseleave="emit('leave')" @focus="previewItem($event, 'edge', edge.id)" @blur="emit('leave')"
          @click.stop="choose(edge.recordId)" @keydown.enter.stop.prevent="choose(edge.recordId)" @keydown.space.stop.prevent="choose(edge.recordId)">
          <path :d="edge.path" class="mindmap-edge-hit" />
          <path :d="edge.path" class="mindmap-edge-line" marker-end="url(#mindmap-direction)" />
          <g v-if="showLabels && percentage >= 60" :transform="`translate(${edge.x}, ${edge.y})`" class="mindmap-edge-label"><rect :x="-Math.min(edge.label.length * 3.5 + 12, 100)" y="-12" :width="Math.min(edge.label.length * 7 + 24, 200)" height="24" rx="8" /><text text-anchor="middle" y="4">{{ shortLabel(edge.label, 25) }}</text></g>
        </g>
      </g>
      <g v-for="node in displayNodes" :key="node.id" data-mindmap-item="node" role="button" tabindex="0" class="mindmap-node"
        :class="{ 'is-person': node.kind === 'person', 'is-selected': selectedId === node.id, 'is-previewed': previewId === node.id, 'is-context': node.context }"
        :transform="`translate(${positions.get(node.id)?.x || 0}, ${positions.get(node.id)?.y || 0})`"
        :aria-label="`${node.name}, ${node.type}, ${node.connectionCount} connections. Open stakeholder details.`"
        @pointerdown.stop="begin($event, node.id)" @click.stop="choose(node.id)" @keydown.enter.stop.prevent="choose(node.id)" @keydown.space.stop.prevent="choose(node.id)"
        @mouseenter="previewItem($event, 'node', node.id)" @mouseleave="emit('leave')" @focus="previewItem($event, 'node', node.id)" @blur="emit('leave')">
        <rect class="mindmap-node-card" :width="NODE_WIDTH" :height="NODE_HEIGHT" rx="12" />
        <rect x="1" y="16" width="4" height="56" rx="2" :fill="roleColor(node.roles[0])" />
        <circle v-if="node.kind === 'person'" cx="27" cy="27" r="14" class="mindmap-node-avatar" :style="{ fill: node.appearance.custom ? node.appearance.background : undefined }" :stroke="node.appearance.custom ? node.appearance.border : 'none'" />
        <rect v-else x="13" y="13" width="28" height="28" rx="7" class="mindmap-node-avatar" :style="{ fill: node.appearance.custom ? node.appearance.background : undefined }" :stroke="node.appearance.custom ? node.appearance.border : 'none'" />
        <g v-if="node.symbol" transform="translate(15 15)" :style="{ color: node.appearance.foreground }" v-html="node.symbol" />
        <text v-else x="27" y="31" text-anchor="middle" class="mindmap-node-initial" :style="{ fill: node.appearance.custom ? node.appearance.foreground : undefined }">{{ initial(node.name) }}</text>
        <text x="49" y="25" class="mindmap-node-name">{{ shortLabel(node.name, 23) }}</text>
        <text x="49" y="43" class="mindmap-node-type">{{ shortLabel(node.jobTitle || node.type, 26) }}</text>
        <text x="15" y="66" class="mindmap-node-role">{{ shortLabel(node.roles.join(' · ') || node.organization || node.industry || 'Stakeholder', 28) }}</text>
        <text x="212" y="78" text-anchor="end" class="mindmap-node-count">{{ node.connectionCount }}</text>
      </g>
    </svg>
    <div class="mindmap-map-controls" aria-label="Mindmap controls">
      <NcButton size="small" variant="secondary" aria-label="Zoom in on stakeholder mindmap" @click="zoom(1.3)"><template #icon><Icon name="plus" :size="18" /></template></NcButton>
      <span class="mindmap-zoom-label" aria-live="off">{{ percentage }}%</span>
      <NcButton size="small" variant="secondary" aria-label="Zoom out on stakeholder mindmap" @click="zoom(1 / 1.3)"><template #icon><span aria-hidden="true">−</span></template></NcButton>
      <NcButton size="small" variant="secondary" @click="fit">Fit all</NcButton>
      <NcButton size="small" variant="tertiary" @click="arrange">Arrange</NcButton>
      <span v-if="percentage < 60" class="mindmap-zoom-hint">Zoom in or browse names to read details</span>
    </div>
    <p v-if="percentage >= 60" class="mindmap-canvas-help">Drag to pan · Drag a card to arrange · Select to open details</p>
  </div>
</template>
