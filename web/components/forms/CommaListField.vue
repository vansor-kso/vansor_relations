<script setup>
import { ref, watch } from 'vue'
const props = defineProps({ modelValue: { type: Array, default: () => [] }, label: String, placeholder: String, disabled: Boolean, help: String })
const emit = defineEmits(['update:modelValue'])
const raw = ref(props.modelValue.join(', '))
const parse = value => value.split(',').map(item => item.trim()).filter(Boolean)
/** Preserve the comma being typed while keeping the parent value a portable list. */
function update(event) { raw.value = event.target.value; emit('update:modelValue', parse(raw.value)) }
watch(() => props.modelValue, value => { if (JSON.stringify(value) !== JSON.stringify(parse(raw.value))) raw.value = value.join(', ') })
</script>
<template><label class="field field-control"><span>{{ label }}</span><input :value="raw" :disabled="disabled" :placeholder="placeholder || 'Separate with commas'" maxlength="5050" @input="update" /><small v-if="help">{{ help }}</small></label></template>
