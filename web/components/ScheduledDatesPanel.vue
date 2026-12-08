<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import Icon from './Icon.vue'
import ScheduledDatesEditor from './forms/ScheduledDatesEditor.vue'
import { newScheduledDate, orderedScheduledDates, SCHEDULED_DATE_CATEGORY_LABELS, SCHEDULED_DATE_LIMIT } from '../lib/scheduled-dates.js'
import { taskScheduleLabel } from '../lib/task-display.js'
import { validateRecordDraft } from '../lib/recordValidation.js'

const props = defineProps({ record: Object, canEdit: Boolean, busy: Boolean, save: Function })
const emit = defineEmits(['notify', 'calendar'])
const editing = ref(false); const saving = ref(false); const draft = ref(null); const error = ref(''); const problems = ref([])
const confirmDiscard = ref(false); const expanded = ref(false)
const dates = computed(() => orderedScheduledDates(props.record.data?.scheduledDates || []))
const visibleDates = computed(() => dates.value.slice(0, expanded.value ? undefined : 5))
let generation = 0; let initial = ''

/** Editing only dates still submits the original revision, preserving conflict protection. */
function edit(add = false) {
  if (!props.canEdit || props.busy) return
  draft.value = JSON.parse(JSON.stringify(props.record))
  draft.value.data.scheduledDates ||= []
  initial = JSON.stringify(draft.value.data.scheduledDates)
  if (add) draft.value.data.scheduledDates.push(newScheduledDate())
  error.value = ''; problems.value = []; editing.value = true; confirmDiscard.value = false
}
function close() {
  if (saving.value || props.busy) return
  if (JSON.stringify(draft.value?.data.scheduledDates || []) !== initial) confirmDiscard.value = true
  else editing.value = false
}
/** Save through the regular record endpoint, which also schedules Calendar synchronization. */
async function submit() {
  if (!props.canEdit || props.busy || saving.value) return
  problems.value = validateRecordDraft(draft.value).filter(problem => problem.section === 'dates')
  if (problems.value.length) return
  const request = generation; saving.value = true; error.value = ''
  try {
    await props.save(JSON.parse(JSON.stringify(draft.value)))
    if (request === generation) { editing.value = false; emit('notify', 'Dates saved. Calendar updates follow your connection settings.') }
  } catch (failure) {
    if (request === generation && failure.name !== 'AbortError') error.value = failure.message + (failure.status === 409 ? ' Your dates are still here. Cancel and reopen to load the latest version.' : '')
  } finally { if (request === generation) saving.value = false }
}
watch(() => props.record.id, () => { generation++; editing.value = false; confirmDiscard.value = false; saving.value = false; expanded.value = false })
watch(() => props.canEdit, allowed => { if (!allowed) { generation++; editing.value = false; confirmDiscard.value = false; saving.value = false } })
onBeforeUnmount(() => { generation++ })
</script>

<template>
  <section class="drawer-section scheduled-dates-panel" aria-label="Record dates and milestones">
    <div class="section-line"><h3>Dates & milestones <span>{{ dates.length }}</span></h3><NcButton v-if="canEdit" variant="tertiary" size="small" :disabled="busy || dates.length >= SCHEDULED_DATE_LIMIT" @click="edit(true)"><template #icon><Icon name="plus" :size="16" /></template>Add date</NcButton></div>
    <ol v-if="dates.length" class="scheduled-dates-list"><li v-for="date in visibleDates" :key="date.id" :class="{ completed: date.completed }"><Icon :name="date.completed ? 'check' : 'clock'" :size="17" /><div><strong>{{ date.label }}</strong><time :datetime="date.dueAt">{{ taskScheduleLabel(date.dueAt) }}</time><small>{{ SCHEDULED_DATE_CATEGORY_LABELS[date.category] || 'Other' }}{{ date.completed ? ' · Completed' : '' }}</small><details v-if="date.notes" class="date-note"><summary>Notes</summary><p class="preserve-lines">{{ date.notes }}</p></details></div></li></ol>
    <p v-else class="muted">Add several dates for this record, such as a meeting, submission deadline and decision.</p>
    <button v-if="dates.length > 5" class="text-button" @click="expanded = !expanded">{{ expanded ? 'Show fewer dates' : `Show all ${dates.length} dates` }}</button>
    <div class="scheduled-dates-actions"><NcButton v-if="canEdit && dates.length" variant="secondary" size="small" :disabled="busy" @click="edit()">Manage dates</NcButton><NcButton variant="tertiary" size="small" @click="emit('calendar')">Calendar connection</NcButton></div>
    <p class="scheduled-panel-help">Each date can have its own Calendar event.</p>
  </section>
  <NcDialog v-if="editing && draft" :open="true" :name="`Dates & milestones · ${record.name}`" :no-close="saving || busy" :close-on-click-outside="false" size="normal" class="vansor-dialog" @update:open="!$event && close()">
    <form class="vansor-ui scheduled-dates-dialog" novalidate @submit.prevent="submit">
      <p v-if="error" class="message error" role="alert">{{ error }}</p>
      <div v-if="problems.length" class="message error" role="alert"><strong>Check these dates</strong><ul><li v-for="problem in problems" :key="problem.field">{{ problem.message }}</li></ul></div>
      <ScheduledDatesEditor v-model="draft.data.scheduledDates" :disabled="busy || saving" />
      <footer class="scheduled-dialog-actions"><NcButton variant="secondary" :disabled="busy || saving" @click="close">Cancel</NcButton><NcButton variant="primary" type="submit" :disabled="busy || saving">{{ saving ? 'Saving…' : 'Save dates' }}</NcButton></footer>
    </form>
  </NcDialog>
  <NcDialog v-if="confirmDiscard" :open="true" name="Discard unsaved dates?" class="vansor-dialog" @update:open="confirmDiscard = false"><p>Your date changes have not been saved.</p><template #actions><NcButton variant="secondary" @click="confirmDiscard = false">Keep editing</NcButton><NcButton variant="error" @click="editing = false; confirmDiscard = false">Discard changes</NcButton></template></NcDialog>
</template>

<style scoped>
.scheduled-dates-panel { padding-top: 16px; border-top: 1px solid var(--line); }
.scheduled-dates-panel .section-line { align-items: center; gap: 8px; }
.scheduled-dates-panel h3 { font-size: 1rem; }
.scheduled-dates-panel h3 span { color: var(--muted); font-weight: 400; font-size: .875rem; margin-left: 4px; }
.scheduled-dates-list { list-style: none; padding: 0; margin: 12px 0; display: grid; gap: 14px; }
.scheduled-dates-list li { display: flex; align-items: start; gap: 9px; }
.scheduled-dates-list svg { flex: 0 0 auto; margin-top: 3px; color: var(--teal); }
.scheduled-dates-list li > div { min-width: 0; display: grid; gap: 3px; }
.scheduled-dates-list strong, .scheduled-dates-list p { overflow-wrap: anywhere; }
.scheduled-dates-list time { font-size: .875rem; }
.scheduled-dates-list small { font-size: .8125rem; color: var(--muted); }
.scheduled-dates-list p { font-size: .875rem; line-height: 1.5; margin: 3px 0 0; }
.date-note summary { color: var(--color-main-text); font-size: .875rem; cursor: pointer; min-height: 28px; line-height: 28px; }
.date-note summary:focus-visible { outline: 2px solid var(--color-primary-element); outline-offset: 3px; border-radius: 4px; }
.scheduled-dates-list .completed strong { color: var(--muted); }
.scheduled-dates-actions, .scheduled-dialog-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.scheduled-panel-help { color: var(--muted); font-size: .8125rem; line-height: 1.5; margin-top: 8px; }
.scheduled-dates-dialog { padding: 4px 12px; }
.scheduled-dialog-actions { justify-content: flex-end; border-top: 1px solid var(--line); padding-top: 16px; margin-top: 20px; }
</style>
