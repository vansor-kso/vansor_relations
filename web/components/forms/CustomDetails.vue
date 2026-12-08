<script setup>
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import RecordField from './RecordField.vue'
const props = defineProps({ modelValue: Object, definitions: { type: Array, default: () => [] }, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const newKey = ref(''); const newValue = ref(''); const error = ref('')
const integrationKeys = new Set(['deckSource', 'calendarSource'])
const visibleDefinitions = computed(() => props.definitions.filter(field => !integrationKeys.has(field.key)))
const extraKeys = computed(() => Object.keys(props.modelValue || {}).filter(key => !integrationKeys.has(key) && !props.definitions.some(field => field.key === key)))
/** Preserve hidden connection identities when editing ordinary business details. */
function update(key, value) { if (!integrationKeys.has(key)) emit('update:modelValue', { ...props.modelValue, [key]: value }) }
function remove(key) { if (integrationKeys.has(key)) return; const result = { ...props.modelValue }; delete result[key]; emit('update:modelValue', result) }
/** Additional values use the same portable customFields object as configured fields. */
function add() {
  const key = newKey.value.trim(); error.value = ''
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)) { error.value = 'Use a key starting with a letter, followed by letters, digits or underscores.'; return }
  if (integrationKeys.has(key)) { error.value = 'Choose another field key.'; return }
  if (key in (props.modelValue || {}) || props.definitions.some(field => field.key === key)) { error.value = 'That field already exists.'; return }
  if (Object.keys(props.modelValue || {}).length >= 80) { error.value = 'A record can have up to 80 custom details.'; return }
  update(key, newValue.value); newKey.value = ''; newValue.value = ''
}
</script>
<template>
  <section class="editor-section"><h3>Custom details</h3>
    <div class="field-grid"><RecordField v-for="field in visibleDefinitions" :key="field.key" :field="{ ...field, label: field.label || field.key, type: field.type === 'boolean' ? 'checkbox' : field.type }" :model-value="modelValue?.[field.key]" :disabled="disabled" @update:model-value="update(field.key, $event)" /></div>
    <div v-for="key in extraKeys" :key="key" class="custom-value-row"><label class="field-control"><span>{{ key }}</span><input v-if="typeof modelValue[key] !== 'boolean'" :type="typeof modelValue[key] === 'number' ? 'number' : 'text'" :value="modelValue[key]" :disabled="disabled" @input="update(key, typeof modelValue[key] === 'number' ? ($event.target.value === '' ? null : Number($event.target.value)) : $event.target.value)" /><input v-else type="checkbox" :checked="modelValue[key]" :disabled="disabled" @change="update(key, $event.target.checked)" /></label><NcButton size="small" variant="tertiary" :disabled="disabled" :aria-label="`Remove ${key}`" @click="remove(key)"><template #icon><Icon name="trash" /></template></NcButton></div>
    <p class="muted">Keep extra business context here. Workspace settings can define reusable fields for the team.</p>
    <div class="custom-value-row"><label class="field-control"><span>Field key</span><input v-model="newKey" placeholder="technology_area" :disabled="disabled" maxlength="64" /></label><label class="field-control"><span>Value</span><input v-model="newValue" :disabled="disabled" maxlength="10000" /></label><NcButton size="small" variant="secondary" :disabled="disabled || !newKey.trim()" @click="add">Add</NcButton></div>
    <p v-if="error" class="danger-text" role="alert">{{ error }}</p>
  </section>
</template>
