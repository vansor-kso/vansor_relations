<script setup>
import { computed } from 'vue'
import { DOCUMENT_WORKFLOW_STATES } from '../../../shared/document-workspaces.js'

const props = defineProps({ modelValue: { type: String, default: 'untouched' }, label: { type: String, default: 'Preparation state' }, disabled: Boolean, readonly: Boolean })
const emit = defineEmits(['update:modelValue'])
const state = computed(() => Object.hasOwn(DOCUMENT_WORKFLOW_STATES, props.modelValue) ? DOCUMENT_WORKFLOW_STATES[props.modelValue] : DOCUMENT_WORKFLOW_STATES.untouched)
</script>

<template>
  <span v-if="readonly" class="document-workflow-badge" :class="`workflow-${state.color}`" :aria-label="`${label}: ${state.label}`"><span class="document-workflow-swatch" aria-hidden="true" />{{ state.label }}</span>
  <label v-else class="document-workflow-control" :class="`workflow-${state.color}`"><span>Preparation</span><span class="document-workflow-value"><span class="document-workflow-swatch" aria-hidden="true" /><select :value="modelValue" :aria-label="label" :disabled="disabled" @change="emit('update:modelValue', $event.target.value)"><option v-for="(option, key) in DOCUMENT_WORKFLOW_STATES" :key="key" :value="key">{{ option.label }}</option></select></span></label>
</template>
