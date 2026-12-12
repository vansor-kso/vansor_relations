<script setup>
import { computed, nextTick, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { DEADLINE_STATUSES } from '../../lib/funding/fields.js'
import { DATE_STATUS_LABELS } from '../../lib/funding/model.js'
import { validateRecordDraft } from '../../lib/recordValidation.js'
const props = defineProps({ modelValue: { type: Array, default: () => [] }, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const datedStatuses = ['confirmed', 'provisional', 'planned', 'window']
const phaseDetails = ref([]); const expandedPhases = ref(new Set())
const allExpanded = computed(() => props.modelValue.length > 0 && props.modelValue.every((item, index) => !item.name || expandedPhases.value.has(item.id || index)))
/** Expand named phases together without modifying their dates or stable IDs. */
function toggleAll() {
  expandedPhases.value = allExpanded.value ? new Set() : new Set(props.modelValue.map((item, index) => item.id || index))
}
/** Keep cutoff time and zone valid when a phase loses its exact or estimated date. */
function update(index, field, value) {
  if (props.disabled) return
  const items = props.modelValue.map((item, position) => position === index ? { ...item, [field]: value } : item)
  if (field === 'dateStatus' && !datedStatuses.includes(value)) Object.assign(items[index], { dueAt: null, time: '', timezone: '' })
  if (field === 'dueAt' && !value) Object.assign(items[index], { time: '', timezone: '' })
  emit('update:modelValue', items)
}
function add() { if (!props.disabled && props.modelValue.length < 200) emit('update:modelValue', [...props.modelValue, { id: crypto.randomUUID(), name: '', dueAt: null, dateStatus: 'unknown', done: false }]) }
/** Reveal every invalid phase using the same rules as the parent form, then focus the first. */
async function revealProblems() {
  let firstInvalid = -1
  for (const [index, item] of props.modelValue.entries()) {
    const issues = validateRecordDraft({ kind: 'funding', name: 'Application phase', data: { deadlines: [item] } })
    if (!issues.some(issue => issue.field === 'deadlines')) continue
    expandedPhases.value.add(item.id || index)
    if (firstInvalid === -1) firstInvalid = index
  }
  if (firstInvalid === -1) return
  await nextTick()
  const item = props.modelValue[firstInvalid]
  const phase = phaseDetails.value[firstInvalid]
  const field = phase?.querySelector(!item.name?.trim() ? '[data-phase-field="name"]' : '[data-phase-field="date"]') || phase?.querySelector('[data-phase-field="certainty"]')
  field?.focus({ preventScroll: true })
  field?.scrollIntoView({ block: 'nearest' })
}
defineExpose({ revealProblems })
</script>
<template>
  <section class="funding-phases-editor">
    <div class="section-line"><h3>Application phases &amp; deadlines</h3><NcButton variant="tertiary" size="small" :disabled="!modelValue.length" @click="toggleAll">{{ allExpanded ? 'Collapse phases' : 'Show all dates & times' }}</NcButton><NcButton variant="secondary" size="small" :disabled="disabled || modelValue.length >= 200" @click="add">Add phase</NcButton></div>
    <p class="field-hint">Use a phase for each application round, review or decision. Only confirmed dates synchronise as funding cutoffs in Calendar.</p>
    <details v-for="(item, index) in modelValue" :key="item.id || index" :ref="element => phaseDetails[index] = element" :open="!item.name || expandedPhases.has(item.id || index)" @toggle="$event.target.open ? expandedPhases.add(item.id || index) : expandedPhases.delete(item.id || index)">
      <summary>{{ item.name || 'New phase' }} <small>{{ [item.dueAt, item.time, item.timezone, DATE_STATUS_LABELS[item.dateStatus]].filter(Boolean).join(' · ') }}</small></summary>
      <div class="field-grid">
        <label class="field-control field full"><span>Phase name *</span><input data-phase-field="name" :value="item.name" maxlength="255" :disabled="disabled" @input="update(index, 'name', $event.target.value)" /></label>
        <label class="field-control field"><span>Date certainty</span><select data-phase-field="certainty" :value="item.dateStatus" :disabled="disabled" @change="update(index, 'dateStatus', $event.target.value)"><option v-for="status in DEADLINE_STATUSES" :key="status" :value="status">{{ DATE_STATUS_LABELS[status] }}</option></select></label>
        <label v-if="datedStatuses.includes(item.dateStatus)" class="field-control field"><span>{{ item.dateStatus === 'confirmed' ? 'Phase date' : 'Estimated phase date (optional)' }}</span><input data-phase-field="date" type="date" :value="item.dueAt" :disabled="disabled" @input="update(index, 'dueAt', $event.target.value || null)" /></label>
        <label class="field-control field"><span>Cutoff time (if specified)</span><input type="time" :value="item.time" :disabled="disabled || !item.dueAt" @input="update(index, 'time', $event.target.value)" /></label>
        <label class="field-control field"><span>Time zone</span><input :value="item.timezone" placeholder="Europe/Copenhagen" :disabled="disabled || !item.dueAt" @input="update(index, 'timezone', $event.target.value)" /></label>
        <label class="field-control field full"><span>Original date / timing wording</span><textarea rows="2" :value="item.dateText" :disabled="disabled" @input="update(index, 'dateText', $event.target.value)" /></label>
        <label class="field-control field full"><span>Conditions / prerequisites</span><textarea rows="2" :value="item.condition" :disabled="disabled" @input="update(index, 'condition', $event.target.value)" /></label>
        <label class="field-control field full"><span>Official source URL</span><input type="url" :value="item.sourceUrl" :disabled="disabled" @input="update(index, 'sourceUrl', $event.target.value)" /></label>
      </div>
      <div class="section-line"><label class="checkbox-label"><input type="checkbox" :checked="item.done" :disabled="disabled" @change="update(index, 'done', $event.target.checked)" />Phase completed</label><NcButton variant="tertiary" size="small" :disabled="disabled" @click="emit('update:modelValue', modelValue.filter((_, position) => position !== index))">Remove phase</NcButton></div>
    </details>
  </section>
</template>
