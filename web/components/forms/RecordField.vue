<script setup>
import RecordPicker from './RecordPicker.vue'
import ScheduleField from './ScheduleField.vue'
import { titleCase } from '../../lib/model.js'
const props = defineProps({ field: Object, modelValue: [String, Number, Boolean, Array], records: Array, members: Array, recordId: String, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
function memberSelection(id, checked) {
  const selected = new Set(Array.isArray(props.modelValue) ? props.modelValue : [])
  checked ? selected.add(id) : selected.delete(id)
  emit('update:modelValue', [...selected])
}
/** Normalize typed inputs once, including empty numbers and comma-separated lists. */
function input(event) {
  const value = event.target.value
  emit('update:modelValue', props.field.type === 'number' ? (value === '' ? null : Number(value))
    : props.field.type === 'list' ? value.split(',').map(item => item.trim()).filter(Boolean) : value)
}
</script>
<template>
  <div class="field" :class="{ full: ['textarea', 'references', 'reference'].includes(field.type) }">
    <RecordPicker v-if="['reference', 'references'].includes(field.type)" :model-value="modelValue || (field.type === 'references' ? [] : '')"
      :records="records" :label="field.label" :kinds="field.kinds" :multiple="field.type === 'references'"
      :exclude-ids="[recordId].filter(Boolean)" :disabled="disabled" :required="field.required"
      @update:model-value="emit('update:modelValue', $event)" />
    <ScheduleField v-else-if="field.type === 'schedule'" :model-value="modelValue || ''" :label="field.label" :disabled="disabled" @update:model-value="emit('update:modelValue', $event)" />
    <fieldset v-else-if="field.type === 'members'" class="member-options"><legend>{{ field.label }}</legend><label v-for="member in members" :key="member.userId" class="checkbox-label"><input type="checkbox" :checked="Array.isArray(modelValue) && modelValue.includes(member.userId)" :disabled="disabled" @change="memberSelection(member.userId, $event.target.checked)" />{{ member.displayName }}</label></fieldset>
    <label v-else class="field-control" :class="{ 'checkbox-label': field.type === 'checkbox' }">
      <span>{{ field.label }}<span v-if="field.required" aria-label="required"> *</span></span>
      <select v-if="field.type === 'select'" :value="modelValue ?? ''" :disabled="disabled" @change="input">
        <option value="">Not set</option><option v-for="option in field.options" :key="option" :value="option">{{ titleCase(option) }}</option>
      </select>
      <select v-else-if="field.type === 'member'" :value="modelValue ?? ''" :disabled="disabled" @change="input">
        <option value="">Unassigned</option><option v-for="member in members" :key="member.userId" :value="member.userId">{{ member.displayName }}</option>
      </select>
      <textarea v-else-if="field.type === 'textarea'" :value="modelValue || ''" :disabled="disabled" rows="3" maxlength="20000" @input="input" />
      <input v-else-if="field.type === 'checkbox'" type="checkbox" :checked="Boolean(modelValue)" :disabled="disabled" @change="emit('update:modelValue', $event.target.checked)" />
      <input v-else :type="field.type === 'list' ? 'text' : field.type" :value="field.type === 'list' ? (modelValue || []).join(', ') : field.type === 'date' ? (modelValue || '').slice(0, 10) : modelValue ?? ''"
        :disabled="disabled" :min="field.min" :max="field.max" :step="field.step" :maxlength="field.type === 'number' ? undefined : 2000"
        :placeholder="field.type === 'list' ? 'Separate with commas' : undefined" @input="input" />
    </label>
    <small v-if="field.help">{{ field.help }}</small>
  </div>
</template>
