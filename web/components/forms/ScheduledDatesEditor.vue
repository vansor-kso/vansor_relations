<script setup>
import { computed } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import Icon from '../Icon.vue'
import ScheduleField from './ScheduleField.vue'
import { newScheduledDate, SCHEDULED_DATE_CATEGORIES, SCHEDULED_DATE_CATEGORY_LABELS, SCHEDULED_DATE_LIMIT } from '../../lib/scheduled-dates.js'

const props = defineProps({ modelValue: { type: Array, default: () => [] }, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const rows = computed(() => Array.isArray(props.modelValue) ? props.modelValue : [])

/** New rows keep a stable identity through edits and reordering. */
function add() {
  if (!props.disabled && rows.value.length < SCHEDULED_DATE_LIMIT) emit('update:modelValue', [...rows.value, newScheduledDate()])
}
/** Immutable updates let the containing record editor track unsaved changes. */
function change(index, key, value) { emit('update:modelValue', rows.value.map((row, i) => i === index ? { ...row, [key]: value } : row)) }
function remove(index) { emit('update:modelValue', rows.value.filter((_, i) => i !== index)) }
/** Move the row, preserving the ID used by its Calendar event. */
function move(index, offset) {
  const next = [...rows.value]; const target = index + offset
  if (target < 0 || target >= next.length) return
  ;[next[index], next[target]] = [next[target], next[index]]
  emit('update:modelValue', next)
}
</script>

<template>
  <section class="scheduled-dates-editor" aria-label="Dates and milestones editor">
    <div class="section-line"><div><h3>Dates & milestones</h3><p class="muted">Keep meetings, proposal deadlines, decisions and deliveries together.</p></div><NcButton variant="secondary" size="small" :disabled="disabled || rows.length >= SCHEDULED_DATE_LIMIT" @click="add"><template #icon><Icon name="plus" :size="16" /></template>Add date</NcButton></div>
    <p class="scheduled-calendar-help"><Icon name="clock" :size="18" /><span>Each saved date has its own Calendar event when deadline creation is enabled in Relations settings. Updates sync while Relations is open.</span></p>
    <p v-if="!rows.length" class="scheduled-date-empty">No additional dates yet. For example, add “Proposal submission”, “Customer meeting” and “Expected decision”.</p>
    <article v-for="(row, index) in rows" :key="row.id || index" class="scheduled-date-editor-row" :aria-label="`Date ${index + 1}`">
      <header><strong>Date {{ index + 1 }}</strong><NcActions force-menu force-name size="small" variant="tertiary" menu-name="Options" :aria-label="`Options for date ${index + 1}`" :disabled="disabled"><NcActionButton close-after-click :disabled="index === 0" @click="move(index, -1)">Move earlier in list</NcActionButton><NcActionButton close-after-click :disabled="index === rows.length - 1" @click="move(index, 1)">Move later in list</NcActionButton><NcActionButton close-after-click @click="remove(index)"><template #icon><Icon name="trash" :size="16" /></template>Remove date</NcActionButton></NcActions></header>
      <label class="field-control"><span>Label for date {{ index + 1 }} *</span><input :value="row.label" maxlength="180" :disabled="disabled" placeholder="For example, proposal submission" @input="change(index, 'label', $event.target.value)" /></label>
      <div class="scheduled-date-fields"><ScheduleField :model-value="row.dueAt" :label="`Date ${index + 1} *`" :disabled="disabled" @update:model-value="change(index, 'dueAt', $event)" /><label class="field-control"><span>Type for date {{ index + 1 }}</span><select :value="row.category || 'other'" :disabled="disabled" @change="change(index, 'category', $event.target.value)"><option v-for="category in SCHEDULED_DATE_CATEGORIES" :key="category" :value="category">{{ SCHEDULED_DATE_CATEGORY_LABELS[category] }}</option></select></label></div>
      <label class="checkbox-label"><input type="checkbox" :checked="Boolean(row.completed)" :disabled="disabled" @change="change(index, 'completed', $event.target.checked)" />{{ `Date ${index + 1} completed` }}</label>
      <details><summary>Notes for date {{ index + 1 }}<span v-if="row.notes"> · Added</span></summary><label class="field-control"><span>Notes</span><textarea :value="row.notes || ''" rows="3" maxlength="4000" :disabled="disabled" placeholder="Preparation, location or useful context…" @input="change(index, 'notes', $event.target.value)" /></label></details>
    </article>
    <div v-if="rows.length" class="scheduled-date-footer"><span class="muted">{{ rows.length }} of {{ SCHEDULED_DATE_LIMIT }} dates</span><NcButton variant="tertiary" size="small" :disabled="disabled || rows.length >= SCHEDULED_DATE_LIMIT" @click="add"><template #icon><Icon name="plus" :size="16" /></template>Add another date</NcButton></div>
  </section>
</template>

<style scoped>
.scheduled-dates-editor { display: grid; gap: 14px; }
.scheduled-dates-editor .section-line { align-items: start; flex-wrap: wrap; gap: 12px; margin: 0; }
.scheduled-dates-editor h3 { margin: 0 0 4px; }
.scheduled-dates-editor p { margin: 0; line-height: 1.5; }
.scheduled-calendar-help { display: flex; align-items: start; gap: 8px; padding: 12px; color: var(--color-text-maxcontrast); background: var(--color-background-hover); border-radius: var(--border-radius-large); font-size: .875rem; }
.scheduled-calendar-help > svg { flex: 0 0 auto; margin-top: 2px; }
.scheduled-date-empty { padding: 16px; border: 1px dashed var(--color-border); border-radius: var(--border-radius-large); color: var(--color-text-maxcontrast); }
.scheduled-date-editor-row { display: grid; gap: 12px; border: 1px solid var(--color-border); border-radius: var(--border-radius-large); padding: 14px; }
.scheduled-date-editor-row header, .scheduled-date-footer { display: flex; gap: 8px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
.scheduled-date-editor-row header strong { font-size: .875rem; }
.scheduled-date-fields { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, .8fr); gap: 12px; align-items: start; }
.scheduled-date-editor-row .field-control { min-width: 0; }
.scheduled-date-editor-row input:not([type=checkbox]), .scheduled-date-editor-row select, .scheduled-date-editor-row textarea { width: 100%; min-width: 0; box-sizing: border-box; }
.scheduled-date-editor-row details summary { cursor: pointer; min-height: 32px; display: list-item; font-size: .875rem; }
.scheduled-date-editor-row details .field-control { margin-top: 8px; }
@media (max-width: 600px) { .scheduled-date-fields { grid-template-columns: 1fr; } .scheduled-date-editor-row { padding: 12px; } }
</style>
