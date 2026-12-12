<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { PRODUCT_DIAGRAMS, diagramPreferences, productDiagram } from '../../lib/products/diagrams.js'

const props = defineProps({ record: { type: Object, required: true }, groups: { type: Array, required: true }, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['select', 'edit', 'documents'])
const choices = ref([])
const picker = ref('')
const style = ref('ring')
const remember = ref(true)
const key = computed(() => 'vansor-product-charts:' + JSON.stringify([props.record.workspaceId, props.record.id]))
const available = computed(() => PRODUCT_DIAGRAMS.filter(item => !choices.value.some(choice => choice.id === item.id)))
const diagrams = computed(() => choices.value.map(choice => ({
  ...choice, label: PRODUCT_DIAGRAMS.find(item => item.id === choice.id).label, ...productDiagram(choice.id, props.groups),
})))
const selected = ref(null)
const limit = ref(8)
const active = computed(() => diagrams.value.find(item => item.id === selected.value?.id)?.rows.find(row => row.label === selected.value?.label))

/** Keep layout choices for this product in this tab. Never store chart values or linked records. */
watch(key, value => {
  selected.value = null
  remember.value = true
  try { choices.value = diagramPreferences(JSON.parse(sessionStorage.getItem(value) || '[]')) }
  catch { choices.value = []; remember.value = false }
  picker.value = available.value[0]?.id || ''
}, { immediate: true })

/** Keep the controls usable even when browser storage is disabled. */
function update(next) {
  choices.value = diagramPreferences(next)
  picker.value = available.value[0]?.id || ''
  if (!active.value) selected.value = null
  try {
    if (choices.value.length) sessionStorage.setItem(key.value, JSON.stringify(choices.value))
    else sessionStorage.removeItem(key.value)
    remember.value = true
  } catch { remember.value = false }
}

/** A second click closes the accessible record list for that segment. */
function drill(id, label) {
  selected.value = selected.value?.id === id && selected.value.label === label ? null : { id, label }
  limit.value = 8
}
</script>

<template>
  <section class="custom-diagrams" aria-label="My diagrams">
    <header>
      <h3>My diagrams</h3>
      <NcButton variant="tertiary" size="small" :disabled="busy" @click="emit('documents')">{{ canEdit ? 'Add a diagram file in Documents' : 'View documents' }}</NcButton>
    </header>
    <div v-if="available.length" class="diagram-controls">
      <select v-model="picker" aria-label="Diagram data">
        <option v-for="option in available" :key="option.id" :value="option.id">{{ option.label }}</option>
      </select>
      <select v-model="style" aria-label="Diagram style">
        <option value="ring">Ring chart</option><option value="bars">Bar chart</option>
      </select>
      <NcButton variant="secondary" size="small" :disabled="!picker" @click="update([...choices, { id: picker, style }])">Add diagram</NcButton>
    </div>
    <small>{{ remember ? 'Layout saved in this tab. Select a category to see linked records.' : 'Browser storage unavailable. Layout changes last until you leave this page.' }}</small>
    <div v-if="diagrams.length" class="diagram-grid">
      <article v-for="chart in diagrams" :key="chart.id" :aria-label="chart.label">
        <header>
          <h4>{{ chart.label }}</h4>
          <NcButton size="small" variant="tertiary" :aria-label="'Remove ' + chart.label" @click="update(choices.filter(item => item.id !== chart.id))">Remove</NcButton>
        </header>
        <template v-if="chart.total">
          <div class="diagram-toolbar">
            <span>{{ chart.total }} linked {{ chart.total === 1 ? 'record' : 'records' }}</span>
            <select :value="chart.style" :aria-label="'Chart style for ' + chart.label" @change="update(choices.map(item => item.id === chart.id ? { id: chart.id, style: $event.target.value } : item))">
              <option value="ring">Ring chart</option><option value="bars">Bar chart</option>
            </select>
          </div>
          <div class="diagram-body">
            <div v-if="chart.style === 'ring'" class="diagram-ring" aria-hidden="true" :style="{ background: chart.fill }"><strong>{{ chart.total }}</strong></div>
            <div class="diagram-legend">
              <button v-for="row in chart.rows" :key="row.label" :aria-expanded="selected?.id === chart.id && active?.label === row.label" @click="drill(chart.id, row.label)">
                <i :style="{ background: row.color }" /><span>{{ row.label }}</span><strong>{{ row.records.length }}</strong>
                <span v-if="chart.style === 'bars'" class="diagram-track"><span :style="{ background:row.color, width:row.size + '%' }" /></span>
              </button>
            </div>
          </div>
          <div v-if="selected?.id === chart.id && active" class="diagram-records">
            <strong>{{ active.label }}</strong>
            <button v-for="item in active.records.slice(0, limit)" :key="item.id" class="text-button" @click="emit('select', item.id)">{{ item.name }}</button>
            <NcButton v-if="active.records.length > limit" variant="tertiary" size="small" @click="limit += 12">Show more ({{ active.records.length - limit }} remaining)</NcButton>
          </div>
        </template>
        <div v-else class="diagram-empty">
          <span>No visible records linked for this diagram.</span>
          <NcButton v-if="canEdit" :disabled="busy" size="small" variant="tertiary" @click="emit('edit', record)">Connect records</NcButton>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.custom-diagrams { display:grid; grid-template-columns:minmax(0,1fr); gap:10px; padding:16px; border:1px solid var(--line); border-radius:12px; min-width:0; }
.custom-diagrams h3,.custom-diagrams h4 { margin:0; font-weight:600; }
.custom-diagrams header,.diagram-controls,.diagram-toolbar,.diagram-empty { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
.custom-diagrams header,.diagram-toolbar { justify-content:space-between; }
.custom-diagrams select { width:auto; max-width:100%; min-width:0; margin:0; }
.diagram-controls select:first-child { flex:1 1 260px; }
.custom-diagrams small,.diagram-toolbar,.diagram-empty { color:var(--muted); font-size:13px; }
.diagram-grid { display:grid; gap:12px; grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr)); }
.diagram-grid article { display:grid; align-content:start; gap:10px; border:1px solid var(--line); border-radius:10px; padding:14px; min-width:0; }
.diagram-body { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:14px; }
.diagram-ring { width:112px; aspect-ratio:1; border-radius:50%; display:grid; place-items:center; }
.diagram-ring strong { display:grid; place-items:center; width:68%; height:68%; font-size:22px; background:var(--paper); border-radius:50%; }
.diagram-legend { display:grid; flex:1 1 178px; min-width:0; }
.diagram-legend button { display:grid; grid-template-columns:12px 1fr auto; align-items:center; gap:5px 8px; border:0; margin:0; padding:8px; background:transparent; color:var(--ink); text-align:start; white-space:normal; height:auto; min-height:36px; }
.diagram-legend button:is(:hover,[aria-expanded=true]) { background:var(--teal-wash); }
.diagram-legend i { width:10px; height:10px; border-radius:50%; }
.diagram-track { grid-column:2/-1; background:var(--line); }
.diagram-track,.diagram-track span { display:block; height:7px; border-radius:5px; }
.diagram-records { border-top:1px solid var(--line); display:grid; justify-items:start; gap:6px; padding-top:10px; }
.diagram-records button { overflow-wrap:anywhere; white-space:normal; text-align:start; }
</style>
