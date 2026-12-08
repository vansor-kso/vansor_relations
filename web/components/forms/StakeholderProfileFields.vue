<script setup>
import { computed } from 'vue'
import RecordField from './RecordField.vue'
import CommaListField from './CommaListField.vue'
import { fieldsFor } from '../../lib/fields.js'
const props = defineProps({ modelValue: Object, kind: String, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const primary = new Set(['expertiseTags', 'sectors', 'partnerRoles', 'services'])
const fields = computed(() => fieldsFor(props.kind).filter(field => field.section === 'partner-profile'))
function update(key, value) { emit('update:modelValue', { ...props.modelValue, [key]: value }) }
</script>
<template>
  <div class="stakeholder-profile-fields">
    <p class="field-hint">Describe what this stakeholder can contribute. Keep unknown facts blank and record the evidence behind important claims.</p>
    <div class="field-grid"><template v-for="field in fields.filter(item => primary.has(item.key))" :key="field.key"><CommaListField v-if="field.type === 'list'" :label="field.label" :model-value="modelValue[field.key] || []" :disabled="disabled" @update:model-value="update(field.key, $event)" /><RecordField v-else :field="field" :model-value="modelValue[field.key]" :disabled="disabled" @update:model-value="update(field.key, $event)" /></template></div>
    <details class="editor-disclosure"><summary>Experience, capacity & evidence <span>Optional</span></summary><div class="field-grid"><template v-for="field in fields.filter(item => !primary.has(item.key))" :key="field.key"><CommaListField v-if="field.type === 'list'" :label="field.label" :model-value="modelValue[field.key] || []" :disabled="disabled" @update:model-value="update(field.key, $event)" /><RecordField v-else :field="field" :model-value="modelValue[field.key]" :disabled="disabled" @update:model-value="update(field.key, $event)" /></template></div></details>
  </div>
</template>
<style scoped>.stakeholder-profile-fields>.field-hint{margin-bottom:14px}.stakeholder-profile-fields .field-grid>*{min-width:0}@media(max-width:600px){.stakeholder-profile-fields .field-grid{grid-template-columns:1fr}}</style>
