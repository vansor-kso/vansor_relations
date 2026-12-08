<script setup>
import { computed, ref, watch } from 'vue'
import { DATE_TODAY } from '../../lib/model.js'
import { scheduleInput, scheduleValue } from '../../lib/schedule.js'

const props = defineProps({ modelValue: String, label: String, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const timed = ref(Boolean(props.modelValue?.includes('T')))
const value = computed(() => timed.value ? scheduleInput(props.modelValue) : (props.modelValue || '').slice(0, 10))
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
watch(() => props.modelValue, next => { if (next) timed.value = next.includes('T') })
/** Changing precision is deliberate; opening and saving a form preserves the exact timestamp. */
function precision(event) {
  const date = (value.value || DATE_TODAY()).slice(0, 10)
  timed.value = event.target.checked
  emit('update:modelValue', timed.value ? scheduleValue(`${date}T09:00`, true) : date)
}
</script>
<template>
  <div class="schedule-field">
    <label class="field-control"><span>{{ label }}</span><input :type="timed ? 'datetime-local' : 'date'" :value="value" :disabled="disabled" @input="emit('update:modelValue', scheduleValue($event.target.value, timed))" /></label>
    <label class="checkbox-label"><input type="checkbox" :checked="timed" :disabled="disabled" @change="precision" />Include a time<span v-if="timed" class="muted"> · {{ timezone }}</span></label>
  </div>
</template>
