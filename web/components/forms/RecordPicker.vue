<script setup>
import { computed } from 'vue'
import NcSelect from '@nextcloud/vue/components/NcSelect'
import { KIND_LABELS } from '../../lib/model.js'

const props = defineProps({
  modelValue: { type: [String, Array], default: '' }, records: { type: Array, default: () => [] },
  label: { type: String, required: true }, kinds: Array, excludeIds: { type: Array, default: () => [] },
  multiple: Boolean, required: Boolean, disabled: Boolean, helperText: String,
})
const emit = defineEmits(['update:modelValue'])
const options = computed(() => props.records
  .filter(record => !record.deletedAt && record.status !== 'archived' && !['view', 'feedback'].includes(record.kind))
  .filter(record => !props.excludeIds.includes(record.id) && (!props.kinds?.length || props.kinds.includes(record.kind)))
  .map(record => ({ id: record.id, label: `${record.name} · ${KIND_LABELS[record.kind]}`, name: record.name, kind: record.kind }))
  .sort((a, b) => a.name.localeCompare(b.name)))
const selected = computed(() => {
  const ids = props.multiple ? (Array.isArray(props.modelValue) ? props.modelValue : []) : [props.modelValue].filter(Boolean)
  const found = ids.map(id => options.value.find(item => item.id === id) || { id, label: 'Unavailable linked record' })
  return props.multiple ? found : found[0] || null
})
/** Keep canonical IDs in the record while the picker presents names and kinds. */
function update(value) { emit('update:modelValue', props.multiple ? (value || []).map(item => item.id) : value?.id || '') }
</script>

<template>
  <NcSelect :model-value="selected" :options="options" label="label" :input-label="label"
    :multiple="multiple" :required="required" :disabled="disabled" :clearable="!required"
    :helper-text="helperText" placeholder="Search by name…" @update:model-value="update">
    <template #no-options>No matching records. Create the record first, then link it here.</template>
  </NcSelect>
</template>
