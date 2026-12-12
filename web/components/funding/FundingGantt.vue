<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import ReadonlyGantt from '../../lib/funding/ReadonlyGantt.js'
import { buildFundingTimeline, ganttTask, timelineStatusLabel } from '../../lib/funding/timeline.js'

const props = defineProps({ records: { type: Array, default: () => [] }, allRecords: { type: Array, default: null }, canEdit: Boolean, singleRecord: Boolean })
const emit = defineEmits(['select', 'edit'])
const optionsId = `gantt-planning-${useId()}`
const container = ref(null); const year = ref(''); const scale = ref('Month')
const includeRelated = ref(!props.singleRecord); const includeAllWork = ref(false); const certainty = ref('all')
const showOptions = ref(false); const page = ref(1); const waitingLimit = ref(30); const showDates = ref(props.singleRecord); const chartError = ref('')
const pageSize = 100
let chart = null; let renderGeneration = 0; let decorationFrame = 0
const timeline = computed(() => buildFundingTimeline(props.records, props.allRecords || props.records, { includeRelated: includeRelated.value, includeAllWork: includeAllWork.value }))
const yearCounts = computed(() => {
  const counts = new Map()
  for (const item of timeline.value.items) {
    const first = Number(item.start.slice(0, 4)); const last = Number(item.end.slice(0, 4))
    // Chart range is bounded to one selected year; long-term plans stay visible.
    for (let value = first; value <= Math.min(last, first + 150); value += 1) counts.set(String(value), (counts.get(String(value)) || 0) + 1)
    if (last > first + 150) counts.set(String(last), (counts.get(String(last)) || 0) + 1)
  }
  return counts
})
const years = computed(() => [...yearCounts.value.keys()].sort())
const visible = computed(() => timeline.value.items.filter(item => (!year.value || (item.start <= `${year.value}-12-31` && item.end >= `${year.value}-01-01`))
  && (certainty.value === 'all' || (certainty.value === 'confirmed' ? item.dateStatus === 'confirmed' : item.dateStatus !== 'confirmed'))))
const pages = computed(() => Math.max(1, Math.ceil(visible.value.length / pageSize)))
const pageItems = computed(() => visible.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const tasks = computed(() => pageItems.value.map(item => {
  // The record name is already the page heading. Keep each deadline readable on phones.
  const prefix = props.singleRecord && props.records[0] ? props.records[0].name + ' · ' : ''
  const label = prefix && item.label.startsWith(prefix) ? item.label.slice(prefix.length) : item.label
  return ganttTask({ ...item, label }, year.value)
}))
const taskById = computed(() => new Map(tasks.value.map(task => [task.id, task.source])))

/** Keep the initial view on the busiest year, while respecting the user's choice. */
watch(years, values => {
  if (!year.value || !values.includes(year.value)) year.value = [...yearCounts.value].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || ''
}, { immediate: true })
watch([year, certainty, includeRelated, includeAllWork, () => props.records], () => { page.value = 1; waitingLimit.value = 30 })
watch(pages, value => { if (page.value > value) page.value = value })

function dates(item) {
  if (item.type === 'window') return `${item.start.slice(0, 7)} – ${item.end.slice(0, 7)} · whole-month estimate`
  const labelDate = value => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`))
  const label = item.start === item.end ? labelDate(item.start) : `${labelDate(item.start)} – ${labelDate(item.end)}`
  return `${label}${item.time ? `, ${item.time} ${item.timezone || ''}` : ''}`
}
function openChartRow(event) {
  if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return
  const group = event.target.closest?.('.bar-wrapper')
  const item = taskById.value.get(group?.getAttribute('data-id'))
  if (item) { event.preventDefault(); emit('select', item.recordId) }
}

/** Give each SVG row a keyboard action and represent single dates as diamonds. */
function decorateChart() {
  const viewport = container.value.querySelector('.gantt-container')
  const firstBar = container.value.querySelector('.bar-wrapper .bar')
  if (viewport && firstBar && viewport.clientWidth < 580) {
    viewport.scrollLeft = Math.max(0, Number(firstBar.getAttribute('x')) - 30)
  }
  for (const group of container.value.querySelectorAll('.bar-wrapper')) {
    const item = taskById.value.get(group.getAttribute('data-id')); if (!item) continue
    group.classList.add(`vr-${item.type}`, `vr-${item.dateStatus === 'confirmed' ? 'confirmed' : 'estimated'}`)
    if (item.completed) group.classList.add('vr-completed')
    group.setAttribute('role', 'button'); group.setAttribute('tabindex', '0')
    group.setAttribute('aria-label', `${item.label}. ${dates(item)}. ${timelineStatusLabel(item.dateStatus)}. Open record.`)
    const title = document.createElementNS('http://www.w3.org/2000/svg', 'title')
    title.textContent = `${item.label}\n${dates(item)}\n${timelineStatusLabel(item.dateStatus)}`
    group.appendChild(title)
    if (item.type !== 'milestone') continue
    const rectangle = group.querySelector('.bar'); if (!rectangle) continue
    const x = Number(rectangle.getAttribute('x'))
    const y = Number(rectangle.getAttribute('y')) + Number(rectangle.getAttribute('height')) / 2
    const diamond = document.createElementNS('http://www.w3.org/2000/svg', 'polygon')
    diamond.setAttribute('points', `${x},${y - 7} ${x + 7},${y} ${x},${y + 7} ${x - 7},${y}`)
    diamond.setAttribute('class', 'vr-deadline-diamond'); group.querySelector('.bar-group')?.appendChild(diamond)
    const label = group.querySelector('.bar-label')
    if (label) { label.setAttribute('x', String(x + 13)); label.setAttribute('text-anchor', 'start') }
  }
}

/** Rebuild a bounded, read-only view after a saved data change or scale change. */
async function renderChart() {
  const generation = ++renderGeneration
  await nextTick()
  if (generation !== renderGeneration || !container.value) return
  cancelAnimationFrame(decorationFrame)
  chart = null; container.value.replaceChildren(); chartError.value = ''
  if (!tasks.value.length) return
  try {
    chart = new ReadonlyGantt(container.value, tasks.value.map(task => ({ ...task })), {
      view_mode: scale.value, readonly: true, readonly_progress: true, readonly_dates: true,
      popup: false, today_button: false, infinite_padding: false, scroll_to: 'start',
      bar_height: 26, padding: 18, container_height: Math.min(510, Math.max(190, 108 + 44 * tasks.value.length)), language: 'en',
    })
    // Frappe measures/repositions SVG labels on its own first animation frame.
    decorationFrame = requestAnimationFrame(() => { if (generation === renderGeneration && container.value) decorateChart() })
  } catch (error) {
    // Keep diagnostics in the browser console without logging funding records.
    console.error('[Workspace] Gantt rendering failed', error)
    chartError.value = 'The chart could not be displayed. Your saved dates are available in the schedule list below.'
    showDates.value = true
  }
}
watch([tasks, scale, container], renderChart, { flush: 'post', immediate: true })
onBeforeUnmount(() => { renderGeneration += 1; cancelAnimationFrame(decorationFrame); chart = null })
</script>

<template>
  <section class="funding-gantt" aria-label="Funding Gantt and schedule">
    <div class="gantt-options">
      <label v-if="years.length" class="gantt-select">Year<select v-model="year" aria-label="Timeline year"><option v-for="value in years" :key="value" :value="value">{{ value }}</option></select></label>
      <label class="gantt-select">Scale<select v-model="scale" aria-label="Timeline scale"><option value="Month">Months</option><option value="Week">Weeks</option><option value="Day">Days</option></select></label>
      <NcButton :pressed="showDates" variant="tertiary" size="small" @click="showDates = !showDates">{{ showDates ? 'Hide schedule list' : 'Show schedule list' }}</NcButton>
      <NcButton :aria-expanded="showOptions" :aria-controls="optionsId" variant="tertiary" size="small" @click="showOptions = !showOptions">{{ showOptions ? 'Fewer options' : 'Planning options' }}{{ includeAllWork || includeRelated === singleRecord || certainty !== 'all' ? ' · active' : '' }}</NcButton>
    </div>
    <div v-if="showOptions" :id="optionsId" class="gantt-scope">
      <label class="gantt-select">Dates<select v-model="certainty" aria-label="Timeline date certainty"><option value="all">All saved dates</option><option value="confirmed">Confirmed deadlines</option><option value="planning">Planning and estimates</option></select></label>
      <label><input v-model="includeRelated" type="checkbox" :disabled="includeAllWork" />Include connected work</label>
      <label v-if="!singleRecord"><input v-model="includeAllWork" type="checkbox" />Include all workspace work</label>
    </div>
    <p class="gantt-guidance">Select a bar or diamond to open its record. Dashed outlines mark estimates. <span v-if="timeline.unscheduled.length">{{ timeline.unscheduled.length }} {{ timeline.unscheduled.length === 1 ? 'item still needs' : 'items still need' }} a date.</span></p>
    <div v-if="chartError" class="gantt-error" role="alert">{{ chartError }}</div>
    <div v-show="visible.length && !chartError" ref="container" class="relations-gantt-chart" role="region" aria-label="Scrollable Gantt chart" tabindex="0" @click="openChartRow" @keydown="openChartRow" />
    <div v-if="!visible.length" class="gantt-empty"><h3>No dated entries in this view</h3><p>Choose another year or add a planned work period or a confirmed deadline. Items without an exact date remain below.</p></div>
    <div v-if="visible.length" class="gantt-pagination">
      <span>{{ (page - 1) * pageSize + 1 }}–{{ Math.min(page * pageSize, visible.length) }} of {{ visible.length }} entries in {{ year }}<span v-if="visible.length < timeline.items.length"> · {{ timeline.items.length - visible.length }} outside the current date filters</span></span>
      <div v-if="pages > 1"><NcButton :disabled="page === 1" variant="tertiary" size="small" @click="page -= 1">Previous</NcButton><span>Page {{ page }} of {{ pages }}</span><NcButton :disabled="page === pages" variant="tertiary" size="small" @click="page += 1">Next</NcButton></div>
    </div>
    <div v-if="showDates && visible.length" class="gantt-schedule" aria-label="Accessible schedule list">
      <article v-for="item in pageItems" :key="item.id"><button class="gantt-record" @click="emit('select', item.recordId)"><strong>{{ item.label }}</strong><span>{{ dates(item) }}</span></button><span class="gantt-certainty">{{ timelineStatusLabel(item.dateStatus) }}{{ item.completed ? ' · Completed' : '' }}</span><NcButton v-if="canEdit" variant="tertiary" size="small" :aria-label="`Edit ${item.record.name}`" @click="emit('edit', item.record)">Edit</NcButton></article>
    </div>
    <details v-if="timeline.unscheduled.length" class="gantt-waiting">
      <summary>Awaiting an exact date <span v-if="timeline.unscheduled.length">{{ timeline.unscheduled.length }}</span></summary>
      <p>Rolling programmes, unannounced calls and portals stay visible without an invented deadline.</p>
      <article v-for="item in timeline.unscheduled.slice(0, waitingLimit)" :key="item.id"><button class="gantt-record" @click="emit('select', item.recordId)"><strong>{{ item.label }}</strong><span>{{ item.reason }}</span></button><span class="gantt-certainty">{{ timelineStatusLabel(item.dateStatus) }}</span><NcButton v-if="canEdit" variant="tertiary" size="small" :aria-label="`Add dates to ${item.record.name}`" @click="emit('edit', item.record)">Add dates</NcButton></article>
      <NcButton v-if="timeline.unscheduled.length > waitingLimit" variant="tertiary" @click="waitingLimit += 50">Show more ({{ timeline.unscheduled.length - waitingLimit }} remaining)</NcButton>
    </details>
  </section>
</template>

<style scoped>
.funding-gantt{container-type:inline-size;display:flex;flex-direction:column;gap:12px;padding:20px;min-width:0}
.gantt-options,.gantt-scales,.gantt-scope,.gantt-pagination,.gantt-pagination>div{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.gantt-options{justify-content:flex-start}.gantt-scales{gap:4px;padding:3px;border:1px solid var(--color-border);border-radius:var(--border-radius-large)}
.gantt-select{display:flex;align-items:center;gap:8px;font-size:14px;white-space:nowrap}.gantt-select select{min-width:110px;margin:0}
.gantt-scope{font-size:14px;background:var(--color-background-hover);padding:14px;border-radius:var(--border-radius-large)}.gantt-scope label{display:flex;align-items:center;gap:7px}.gantt-scope input{margin:0}.gantt-scope>span{margin-inline-start:auto;color:var(--color-text-maxcontrast)}
.gantt-guidance,.gantt-waiting>p{margin:0;color:var(--color-text-maxcontrast);font-size:14px;line-height:1.55}.gantt-guidance{max-width:1000px}
.relations-gantt-chart{width:100%;min-width:0;min-height:180px;border:1px solid var(--color-border);border-radius:var(--border-radius-large);overflow:hidden}
.gantt-pagination{justify-content:space-between;font-size:14px}.gantt-pagination>div{gap:8px}.gantt-empty{padding:32px;text-align:center;border:1px dashed var(--color-border);border-radius:var(--border-radius-large)}.gantt-empty h3{margin:0 0 8px}
.gantt-error{padding:12px;border:1px solid var(--color-warning);border-radius:var(--border-radius-large)}
.gantt-schedule,.gantt-waiting{border:1px solid var(--color-border);border-radius:var(--border-radius-large);overflow:hidden}
.gantt-schedule article,.gantt-waiting article{display:flex;align-items:center;gap:12px;padding:12px 16px;border-top:1px solid var(--color-border)}
.gantt-waiting summary{padding:16px;font-weight:600;cursor:pointer}.gantt-waiting summary span{margin-inline-start:8px;color:var(--color-text-maxcontrast)}.gantt-waiting>p{padding:0 16px 16px}.gantt-waiting>button{margin:12px}
.gantt-record{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px;border:0;background:transparent;text-align:start;padding:4px;margin:0;white-space:normal;height:auto;line-height:1.4;border-radius:var(--border-radius)}.gantt-record:hover{background:var(--color-background-hover)}.gantt-record strong{font-size:14px;overflow-wrap:anywhere;white-space:normal}.gantt-record span{color:var(--color-text-maxcontrast);font-size:14px}.gantt-certainty{font-size:14px;min-width:0;max-width:180px;overflow-wrap:anywhere;color:var(--color-text-maxcontrast)}
@container(max-width:700px){.gantt-schedule article,.gantt-waiting article{flex-wrap:wrap;gap:8px}.gantt-record{flex-basis:100%}.gantt-certainty{flex:1}}
@media(max-width:700px){.funding-gantt{padding:12px}.gantt-scope>span{margin:0;width:100%}.gantt-schedule article,.gantt-waiting article{flex-wrap:wrap;gap:8px}.gantt-record{flex-basis:100%}.gantt-certainty{flex:1}}
</style>

<style>
/* Version 1.2.2 omits a public CSS subpath in its package export map. */
@import '../../../node_modules/frappe-gantt/dist/frappe-gantt.css';
.relations-gantt-chart .gantt-container{--g-row-color:var(--color-main-background);--g-header-background:var(--color-background-dark);--g-border-color:var(--color-border);--g-row-border-color:var(--color-border);--g-tick-color:var(--color-border);--g-tick-color-thick:var(--color-border-dark);--g-weekend-highlight-color:var(--color-background-hover);--g-text-dark:var(--color-main-text);--g-text-light:var(--color-main-text);--g-text-muted:var(--color-text-maxcontrast);--g-weekend-label-color:var(--color-text-maxcontrast);--g-today-highlight:var(--color-primary-element);--g-actions-background:var(--color-background-dark);--g-bar-color:var(--color-primary-element-light);--g-progress-color:var(--color-primary-element);--g-handle-color:var(--color-primary-element);width:100%}
.relations-gantt-chart .gantt .bar-label{font-size:14px;fill:var(--color-main-text)}.relations-gantt-chart .gantt-container .lower-text,.relations-gantt-chart .gantt-container .upper-text{font-size:14px}
.relations-gantt-chart .bar-wrapper{cursor:pointer}.relations-gantt-chart .bar-wrapper:focus-visible{outline:2px solid var(--color-primary-element);outline-offset:3px}
.relations-gantt-chart .vr-estimated .bar{stroke:var(--color-primary-element);stroke-width:1.5;stroke-dasharray:5 3;fill:var(--color-primary-element-light)}
.relations-gantt-chart .vr-window .bar{fill:var(--color-background-hover);stroke:var(--color-text-maxcontrast);stroke-dasharray:3 3}
.relations-gantt-chart .vr-milestone .bar,.relations-gantt-chart .vr-milestone .bar-progress{visibility:hidden}.relations-gantt-chart .vr-deadline-diamond{fill:var(--color-primary-element);stroke:var(--color-primary-element);stroke-width:1.5}.relations-gantt-chart .vr-estimated .vr-deadline-diamond{fill:var(--color-main-background);stroke-dasharray:3 2}.relations-gantt-chart .vr-completed .vr-deadline-diamond{fill:var(--color-success);stroke:var(--color-success)}
.relations-gantt-chart .handle-group,.relations-gantt-chart .gantt-container>.popup-wrapper{display:none}
</style>
