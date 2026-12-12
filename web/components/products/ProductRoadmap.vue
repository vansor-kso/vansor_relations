<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import RoadmapStages from './RoadmapStages.vue'
import ReadonlyGantt from '../../lib/funding/ReadonlyGantt.js'
import { ganttTask } from '../../lib/funding/timeline.js'
import { productRoadmap, roadmapInYear, roadmapYears } from '../../lib/products/roadmap.js'
import { productsAtStage } from '../../lib/products/visuals.js'
import { dateLabel } from '../../lib/model.js'

const props = defineProps({ records: { type: Array, default: () => [] }, stage: { type: String, default: '' }, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['select', 'edit', 'move-stage', 'update:stage'])
const container = ref(null); const year = ref(''); const scale = ref('Month'); const showList = ref(false)
const page = ref(1); const error = ref(''); const undatedLimit = ref(12); const pageSize = 100
let generation = 0; let frame = 0; let chart = null
const stage = computed({ get: () => props.stage, set: value => emit('update:stage', value) })
const timeline = computed(() => productRoadmap(productsAtStage(props.records, stage.value)))
const years = computed(() => roadmapYears(timeline.value.items))
const visible = computed(() => roadmapInYear(timeline.value.items, year.value))
const pages = computed(() => Math.max(1, Math.ceil(visible.value.length / pageSize)))
const pageItems = computed(() => visible.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const tasks = computed(() => pageItems.value.map(item => ganttTask(item, year.value)))
const byTask = computed(() => new Map(tasks.value.map(task => [task.id, task.source])))
const scheduledCount = computed(() => new Set(timeline.value.items.map(item => item.recordId)).size)

/** Default to the busiest roadmap year and retain a deliberate user selection. */
watch(years, values => {
  if (!values.some(item => item.year === year.value)) year.value = [...values].sort((a, b) => b.count - a.count || a.year.localeCompare(b.year))[0]?.year || ''
}, { immediate: true })
watch([year, stage, () => props.records], () => { page.value = 1; undatedLimit.value = 12 })
watch(pages, value => { page.value = Math.min(page.value, value) })
function dates(item) { return item.start === item.end ? dateLabel(item.start) : `${dateLabel(item.start)} – ${dateLabel(item.end)}` }
function openRow(event) {
  if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return
  const item = byTask.value.get(event.target.closest?.('.bar-wrapper')?.getAttribute('data-id'))
  if (item) { event.preventDefault(); emit('select', item.recordId) }
}

/** Restore keyboard actions and exact-date diamonds after Frappe lays out its labels. */
function decorate() {
  for (const group of container.value.querySelectorAll('.bar-wrapper')) {
    const item = byTask.value.get(group.getAttribute('data-id')); if (!item) continue
    group.setAttribute('role', 'button'); group.setAttribute('tabindex', '0')
    group.setAttribute('aria-label', `${item.label}. ${dates(item)}. Open product.`)
    group.classList.add(item.completed ? 'product-date-complete' : 'product-date-planned')
    const title = document.createElementNS('http://www.w3.org/2000/svg', 'title')
    title.textContent = `${item.label}\n${dates(item)}`; group.appendChild(title)
    if (item.type !== 'milestone') continue
    group.classList.add('product-date-milestone')
    const rect = group.querySelector('.bar'); if (!rect) continue
    const x = Number(rect.getAttribute('x')); const y = Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')) / 2
    const diamond = document.createElementNS('http://www.w3.org/2000/svg', 'polygon')
    diamond.setAttribute('points', `${x},${y - 7} ${x + 7},${y} ${x},${y + 7} ${x - 7},${y}`)
    diamond.setAttribute('class', 'product-roadmap-diamond'); group.querySelector('.bar-group')?.appendChild(diamond)
    const label = group.querySelector('.bar-label'); if (label) { label.setAttribute('x', String(x + 13)); label.setAttribute('text-anchor', 'start') }
  }
  fitLabelCanvas()
  updateChartHeader()
}

/** Keep one readable sticky date label without the engine's editing scroll handler. */
function updateChartHeader() {
  const scroller = container.value?.querySelector('.gantt-container'); if (!scroller) return
  const labels = [...scroller.querySelectorAll('.upper-text')].map(element => ({
    element, left: Number.parseFloat(element.style.left) || 0,
    width: element.getBoundingClientRect().width - (element.classList.contains('current-upper') ? 17 : 0),
  })).sort((a, b) => a.left - b.left)
  if (!labels.length) return
  let active = 0
  for (let index = 1; index < labels.length; index++) {
    // Hand the pinned label over before the incoming month/year can overlap it.
    if (labels[index].left - scroller.scrollLeft <= labels[active].width + 34) active = index
    else break
  }
  labels.forEach((label, index) => label.element.classList.toggle('current-upper', index === active))
}

/** Extend only the drawing surface so trailing labels remain scrollable. */
function fitLabelCanvas() {
  const svg = container.value.querySelector('svg.gantt')
  const transform = svg?.getScreenCTM(); if (!svg || !transform) return
  const inverse = transform.inverse()
  const currentWidth = svg.viewBox.baseVal.width || svg.width.baseVal.value
  let right = currentWidth
  for (const label of svg.querySelectorAll('.bar-label')) {
    const bounds = label.getBoundingClientRect()
    const point = svg.createSVGPoint(); point.x = bounds.right; point.y = bounds.top
    const edge = point.matrixTransform(inverse).x
    if (Number.isFinite(edge)) right = Math.max(right, edge + 24)
  }
  const width = Math.ceil(right)
  if (width <= currentWidth) return
  // Width and viewBox grow together; date/bar coordinates are unchanged.
  svg.setAttribute('width', String(width))
  if (svg.hasAttribute('viewBox')) svg.viewBox.baseVal.width = width
  for (const background of svg.querySelectorAll('.grid-background, .grid-row')) background.setAttribute('width', String(width))
  const header = container.value.querySelector('.grid-header'); if (header) header.style.width = `${width}px`
}

/** Rebuild a bounded read-only chart; editing always uses validated product forms. */
async function render() {
  const current = ++generation; await nextTick()
  if (current !== generation || !container.value) return
  cancelAnimationFrame(frame); chart = null; container.value.replaceChildren(); error.value = ''
  if (!tasks.value.length) return
  try {
    chart = new ReadonlyGantt(container.value, tasks.value.map(task => ({ ...task })), {
      view_mode: scale.value, readonly: true, readonly_progress: true, readonly_dates: true,
      popup: false, today_button: false, infinite_padding: false, scroll_to: 'start',
      bar_height: 26, padding: 18, container_height: 430, language: 'en',
    })
    // Frappe accepts a Date; clamp January to its rendered range for late-year-only plans.
    if (year.value) chart.set_scroll_position(new Date(Math.max(new Date(`${year.value}-01-01T00:00:00`).valueOf(), chart.gantt_start.valueOf())))
    frame = requestAnimationFrame(() => { if (current === generation && container.value) decorate() })
  } catch {
    error.value = 'The chart is unavailable. All saved dates are shown in the schedule list.'; showList.value = true
  }
}
watch([tasks, scale, container], render, { flush: 'post', immediate: true })
onBeforeUnmount(() => { generation++; cancelAnimationFrame(frame); chart = null })
</script>

<template>
  <section class="product-roadmap" aria-label="Product roadmap">
    <RoadmapStages v-model:stage="stage" :records="records" :can-edit="canEdit" :busy="busy" @select="emit('select', $event)" @edit="emit('edit', $event)" @move-stage="(record, value) => emit('move-stage', record, value)" />
    <div class="product-roadmap-tools"><label v-if="years.length">Year<select v-model="year" aria-label="Product roadmap year"><option v-for="item in years" :key="item.year" :value="item.year">{{ item.year }}</option></select></label><label v-if="years.length">Scale<select v-model="scale" aria-label="Product roadmap scale"><option value="Month">Months</option><option value="Week">Weeks</option></select></label><NcButton v-if="visible.length" variant="tertiary" size="small" :pressed="showList" @click="showList = !showList">{{ showList ? 'Hide date list' : 'Show date list' }}</NcButton></div>
    <p class="product-roadmap-guidance">{{ scheduledCount }} products or ideas have dates. Bars show planned work; diamonds show a delivery, decision or named milestone. Select one to open its record.</p>
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <div v-show="visible.length && !error" ref="container" class="product-roadmap-chart" role="region" aria-label="Scrollable product roadmap chart" tabindex="0" @click="openRow" @keydown="openRow" @scroll.capture="updateChartHeader" />
    <div v-if="!visible.length" class="products-empty"><h3>Give your roadmap its first date</h3><p>Add a planned start and finish, a decision date, or several named milestones. Undated ideas remain below until you are ready to schedule them.</p></div>
    <div v-if="visible.length" class="product-roadmap-pagination"><span>{{ (page - 1) * pageSize + 1 }}–{{ Math.min(page * pageSize, visible.length) }} of {{ visible.length }} dates in {{ year }}</span><div v-if="pages > 1"><NcButton :disabled="page === 1" variant="tertiary" size="small" @click="page--">Previous</NcButton><span>{{ page }} / {{ pages }}</span><NcButton :disabled="page === pages" variant="tertiary" size="small" @click="page++">Next</NcButton></div></div>
    <div v-if="showList && visible.length" class="product-date-list" aria-label="Product roadmap date list"><article v-for="item in pageItems" :key="item.id"><button class="product-plan-name" @click="emit('select', item.recordId)"><strong>{{ item.label }}</strong><span>{{ dates(item) }}{{ item.completed ? ' · Completed' : '' }}</span></button><NcButton v-if="canEdit" variant="tertiary" size="small" :aria-label="`Edit dates for ${item.record.name}`" @click="emit('edit', item.record)">Edit dates</NcButton></article></div>
    <section v-if="timeline.unscheduled.length" class="product-unscheduled"><header><h3>Not scheduled yet <span>{{ timeline.unscheduled.length }}</span></h3><p>Keep early ideas here. Add dates when the next step is clear.</p></header><article v-for="item in timeline.unscheduled.slice(0, undatedLimit)" :key="item.id"><button class="product-plan-name" @click="emit('select', item.recordId)"><strong>{{ item.record.name }}</strong><span>{{ item.record.data.decisionNotes || 'Choose a next step' }}</span></button><NcButton v-if="canEdit" variant="secondary" size="small" :aria-label="`Plan ${item.record.name}`" @click="emit('edit', item.record)">Add dates</NcButton></article><NcButton v-if="timeline.unscheduled.length > undatedLimit" variant="tertiary" @click="undatedLimit += 20">Show more ({{ timeline.unscheduled.length - undatedLimit }} remaining)</NcButton></section>
  </section>
</template>

<style>
@import '../../../node_modules/frappe-gantt/dist/frappe-gantt.css';
.product-roadmap-chart .gantt-container { --g-row-color:var(--color-main-background);--g-header-background:var(--color-background-dark);--g-border-color:var(--color-border);--g-row-border-color:var(--color-border);--g-tick-color:var(--color-border);--g-tick-color-thick:var(--color-border-dark);--g-weekend-highlight-color:var(--color-background-hover);--g-text-dark:var(--color-main-text);--g-text-light:var(--color-main-text);--g-text-muted:var(--color-text-maxcontrast);--g-weekend-label-color:var(--color-text-maxcontrast);--g-today-highlight:var(--color-primary-element);--g-actions-background:var(--color-background-dark);--g-bar-color:var(--color-primary-element-light);--g-progress-color:var(--color-primary-element);width:100%; }
.product-roadmap-chart .gantt .bar-label,.product-roadmap-chart .lower-text,.product-roadmap-chart .upper-text{font-size:14px;fill:var(--color-main-text)}
.product-roadmap-chart .upper-text.current-upper{z-index:1}
.product-roadmap-chart .bar-wrapper{cursor:pointer}.product-roadmap-chart .bar-wrapper:focus-visible{outline:2px solid var(--color-primary-element);outline-offset:3px}
.product-roadmap-chart .product-date-planned .bar{stroke:var(--color-primary-element);stroke-width:1;stroke-dasharray:4 3}
.product-roadmap-chart .product-date-milestone .bar,.product-roadmap-chart .product-date-milestone .bar-progress{visibility:hidden}.product-roadmap-chart .product-roadmap-diamond{fill:var(--color-primary-element)}
.product-roadmap-chart .product-date-complete .product-roadmap-diamond{fill:var(--color-success)}.product-roadmap-chart .handle-group,.product-roadmap-chart .popup-wrapper{display:none}
</style>
