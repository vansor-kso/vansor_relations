<script setup>
import { computed, ref, watch } from 'vue'
import { DATE_TODAY } from '../../lib/model.js'
import { scheduleInput, scheduleValue, shiftTime, validSchedule } from '../../lib/schedule.js'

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
    <div v-if="timed && validSchedule(modelValue)" class="clock-steps" role="group" :aria-label="'Adjust ' + label">
      <button v-for="step in [-60, -15, 15, 60]" :key="step" type="button" :disabled="disabled"
        :aria-label="label + ' ' + Math.abs(step) + ' minutes ' + (step < 0 ? 'earlier' : 'later')"
        @click="emit('update:modelValue', shiftTime(modelValue, step))">
        {{ step > 0 ? '+' : '−' }}{{ Math.abs(step) === 60 ? '1 h' : '15 min' }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.clock-steps { display:flex; gap:5px; flex-wrap:wrap; }
.clock-steps button { color:var(--color-main-text); background:var(--color-background-hover); min-height:32px; padding:4px 10px; border-radius:15px; border:1px solid var(--color-border); font-size:13px; }
.clock-steps button:hover { background:var(--color-primary-element-light); }
</style>
