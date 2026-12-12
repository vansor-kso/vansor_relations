<script setup>
import { computed } from 'vue'
import { DATE_TODAY } from '../../lib/model.js'
import { deadlineRange, deadlineYears } from '../../lib/map/deadlines.js'

const props = defineProps({ modelValue: { type: Object, default: () => ({}) }, records: { type: Array, default: () => [] }, additionalYears: { type: Array, default: () => [] }, idPrefix: { type: String, default: 'map-deadline' }, help: { type: String, default: 'Includes dates recorded on linked work and relationship reviews. Undated work is excluded; estimates retain their recorded certainty.' } })
const emit = defineEmits(['update:modelValue'])
const range = computed(() => deadlineRange(props.modelValue))
const years = computed(() => [...new Set([...deadlineYears(props.records), ...props.additionalYears, props.modelValue.deadlineYear].filter(Boolean))].sort())
function update(key, value) { emit('update:modelValue', { ...props.modelValue, [key]: value }) }
function chooseMode(value) {
  emit('update:modelValue', { ...props.modelValue, deadlineMode: value, deadlineYear: props.modelValue.deadlineYear || String(Number(DATE_TODAY().slice(0, 4)) + 1) })
}
</script>

<template>
  <fieldset class="map-deadline-controls">
    <legend>Deadline period</legend>
    <label :for="`${idPrefix}-mode`"><span>Show deadlines</span><select :id="`${idPrefix}-mode`" :value="modelValue.deadlineMode || 'all'" @change="chooseMode($event.target.value)"><option value="all">All dates</option><option value="year">A specific year</option><option value="range">Custom date range</option></select></label>
    <label v-if="modelValue.deadlineMode === 'year'" :for="`${idPrefix}-year`"><span>Year</span><select :id="`${idPrefix}-year`" :value="modelValue.deadlineYear" @change="update('deadlineYear', $event.target.value)"><option v-for="year in years" :key="year" :value="year">{{ year }}</option></select></label>
    <div v-if="modelValue.deadlineMode === 'range'" class="filter-pair">
      <label :for="`${idPrefix}-from`"><span>From</span><input :id="`${idPrefix}-from`" type="date" :value="modelValue.deadlineFrom || ''" @change="update('deadlineFrom', $event.target.value)" /></label>
      <label :for="`${idPrefix}-to`"><span>Through</span><input :id="`${idPrefix}-to`" type="date" :value="modelValue.deadlineTo || ''" @change="update('deadlineTo', $event.target.value)" /></label>
    </div>
    <template v-if="range.active">
      <label class="checkbox-label"><input type="checkbox" :checked="modelValue.deadlineIncludeCompleted" @change="update('deadlineIncludeCompleted', $event.target.checked)" />Include completed work</label>
      <p v-if="range.error" class="danger-text" role="alert">{{ range.error }}</p>
      <p v-else class="map-deadline-help">{{ help }}</p>
    </template>
  </fieldset>
</template>

<style scoped>
.map-deadline-controls { border: 0; border-top: 1px solid var(--line); margin: 4px 0 12px; padding: 10px 0 0; min-width: 0; }
.map-deadline-controls legend { font-size: .875rem; font-weight: 600; padding: 0 6px 0 0; color: var(--ink); }
.map-deadline-controls label > span { font-size: .875rem; }
.map-deadline-controls input[type=date] { width: 100%; min-width: 0; max-width: 100%; min-height: 38px; margin: 0; box-sizing: border-box; font-size: .875rem; }
.map-deadline-help { margin: 0; font-size: .8125rem; line-height: 1.45; color: var(--muted); }
.map-deadline-controls p[role=alert] { font-size: .875rem; margin: 4px 0; }
</style>
