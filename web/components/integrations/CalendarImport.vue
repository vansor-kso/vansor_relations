<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcSelect from '@nextcloud/vue/components/NcSelect'
import RecordPicker from '../forms/RecordPicker.vue'
import { api } from '../../lib/api.js'
import { browseCalendarEvents, importCalendarEvent } from '../../lib/integrations/calendar.js'
import { DATE_TODAY, dateLabel } from '../../lib/model.js'
import { useCalendarImportResults } from '../../composables/useCalendarImportResults.js'

const props = defineProps({ records: { type: Array, default: () => [] }, relatedRecord: Object, canEdit: Boolean })
const emit = defineEmits(['imported', 'notify'])
const calendars = ref([]); const calendarKey = ref('')
const from = ref(DATE_TODAY()); const to = ref(`${Number(DATE_TODAY().slice(0, 4)) + 1}-12-31`)
const visibility = ref('restricted'); const relatedId = ref(props.relatedRecord?.id || '')
const { events, selected, loading, searched, error, truncated, load } = useCalendarImportResults({ calendarKey, from, to }, browseCalendarEvents)
const importing = ref(false); const calendarsLoading = ref(true)
const busy = computed(() => loading.value || importing.value || calendarsLoading.value)
const controller = new AbortController(); const signal = controller.signal
function when(value) { return value?.includes('T') ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : dateLabel(value) }
function toggle(url) { const next = new Set(selected.value); next.has(url) ? next.delete(url) : next.add(url); selected.value = next }
async function importSelected() {
  if (busy.value || !props.canEdit || !selected.value.size) return
  importing.value = true; error.value = ''; let count = 0
  try {
    for (const event of events.value.filter(item => selected.value.has(item.url))) {
      signal.throwIfAborted()
      const result = await importCalendarEvent(event, { visibility: visibility.value, relatedId: relatedId.value }, signal)
      signal.throwIfAborted(); emit('imported', result.record); count++
      const next = new Set(selected.value); next.delete(event.url); selected.value = next
    }
    emit('notify', `${count} Calendar ${count === 1 ? 'event connected' : 'events connected'}. Existing links were reused.`)
  } catch (failure) { if (!signal.aborted) error.value = `${count ? `${count} connected. ` : ''}${failure.message}` }
  finally { if (!signal.aborted) importing.value = false }
}
onMounted(async () => {
  try { const result = await api('/integrations/calendars', { signal }); signal.throwIfAborted(); calendars.value = result.items; calendarKey.value = result.items[0]?.key || '' }
  catch (failure) { if (!signal.aborted) error.value = failure.message }
  finally { if (!signal.aborted) calendarsLoading.value = false }
})
onBeforeUnmount(() => controller.abort())
</script>

<template>
  <section class="calendar-import">
    <h3>Import from Calendar</h3>
    <p class="muted">Choose a calendar and period, then select the events to track as tasks.</p>
    <p v-if="calendarsLoading" class="integration-empty-state" role="status">Loading your calendars…</p>
    <p v-else-if="!calendars.length && !error" class="integration-empty-state">No editable calendars are available. Check Connection settings, or open Calendar to create one or check your access.</p>
    <div class="calendar-import-filters">
      <label class="field"><span>Calendar</span><select v-model="calendarKey" :disabled="busy"><option value="">Choose calendar</option><option v-for="calendar in calendars" :key="calendar.key" :value="calendar.key">{{ calendar.name }}</option></select></label>
      <label class="field"><span>From</span><input v-model="from" type="date" :disabled="busy" /></label>
      <label class="field"><span>Through</span><input v-model="to" type="date" :disabled="busy" /></label>
      <NcButton class="calendar-search-action" variant="secondary" :disabled="busy || !calendarKey || !from || !to || from > to" @click="load">{{ loading ? 'Finding events…' : 'Find events' }}</NcButton>
    </div>
    <p v-if="truncated" class="muted">Showing 200 events. Choose a narrower period to see the rest.</p>
    <div v-if="events.length" class="calendar-import-options">
      <div class="field"><RecordPicker v-model="relatedId" :records="records" :kinds="['organization', 'person', 'funding', 'initiative', 'project']" :disabled="busy || !canEdit" label="Connect to" helper-text="Optional. Search for a stakeholder, funding item or project." /></div>
      <div class="field"><NcSelect v-model="visibility" :options="['restricted', 'workspace']" :get-option-label="value => value === 'restricted' ? 'Private to me' : 'Workspace'" input-label="New task access" :clearable="false" :searchable="false" :disabled="busy" /></div>
    </div>
    <ul class="calendar-import-list"><li v-for="event in events" :key="event.url"><label><input type="checkbox" :checked="selected.has(event.url)" :disabled="busy || event.recurring || !canEdit" @change="toggle(event.url)" /><span><strong>{{ event.name }}</strong><small>{{ when(event.start) }}<template v-if="event.allDay"> · All day</template><template v-if="event.recurring"> · Recurring series — manage in Calendar</template></small></span></label></li></ul>
    <NcButton v-if="events.length && canEdit" variant="primary" :disabled="busy || !selected.size" @click="importSelected">{{ busy ? 'Connecting…' : `Import ${selected.size || ''} selected` }}</NcButton>
    <p v-if="!events.length && calendarKey && !busy && !error" class="integration-empty-state">{{ searched ? 'No events found in this period. Try a different period or calendar.' : 'Choose a period, then select Find events.' }}</p>
    <details class="connection-help"><summary>How Calendar imports work</summary><p>The original event stays in Calendar. Repeated imports reuse the same task. Only calendars you can edit are listed. Invitation changes and recurring series remain managed in Calendar.</p></details>
    <p v-if="error" class="danger-text" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.calendar-import-filters, .calendar-import-options { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; margin-block: 1rem; }
.calendar-import-filters .field, .calendar-import-options .field { flex: 1 1 10rem; min-width: 0; margin: 0; }
.calendar-import-filters .calendar-search-action { min-height: 38px; margin: 0; }
.calendar-import-options { align-items: start; }
.calendar-import-list { list-style: none; padding: 0; max-height: 24rem; overflow: auto; margin-block: 1rem; }
.calendar-import-list li { border-bottom: 1px solid var(--color-border); }
.calendar-import-list label { display: flex; align-items: start; gap: .75rem; padding: .8rem .25rem; }
.calendar-import-list input { flex: 0 0 auto; margin-block-start: .2rem; }
.calendar-import-list label > span { min-width: 0; overflow-wrap: anywhere; }
.calendar-import-list strong { font-size: .9375rem; }
.calendar-import-list small { display: block; color: var(--color-text-maxcontrast); margin-top: .2rem; }
</style>
