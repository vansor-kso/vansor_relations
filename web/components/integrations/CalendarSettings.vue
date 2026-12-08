<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { generateUrl } from '@nextcloud/router'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import ConnectionCard from './ConnectionCard.vue'
import { connectionBadge } from '../../lib/integrations/settings-state.js'
import { useConnectionSettings } from '../../lib/integrations/use-connection-settings.js'
import { createPersonalCalendar, newCalendarAttempt, writableCalendars } from '../../lib/integrations/connection-setup.js'

const emit = defineEmits(['notify', 'connections'])
const calendars = ref([])
const creating = ref(false); const showCreate = ref(false); const calendarName = ref('Relations')
const createError = ref(''); const attempt = ref(null)
let createController; let active = true
const { draft, saved, status, loading, saving, error, message, checkedAt, dirty, refresh, save, reset } = useConnectionSettings('calendar', async (current, signal) => {
  const rows = current.calendar?.available ? await writableCalendars(signal) : []
  signal.throwIfAborted()
  calendars.value = rows
}, text => emit('notify', text))
const available = computed(() => status.value?.calendar?.available === true)
const busy = computed(() => loading.value || saving.value || creating.value)
const selected = computed(() => calendars.value.find(calendar => calendar.key === draft.calendarKey))
const savedCalendar = computed(() => calendars.value.find(calendar => calendar.key === saved.value.calendarKey))
const badge = computed(() => connectionBadge({ loading: loading.value, error: error.value, available: status.value?.calendar?.available,
  configured: Boolean(saved.value.calendarKey), enabled: saved.value.calendarEnabled, checked: Boolean(checkedAt.value), valid: Boolean(savedCalendar.value) }))

/** Enabling creation needs a fresh writable choice; pausing remains possible after access changes. */
function saveCalendar() {
  return save(() => {
    if (draft.calendarEnabled && (!available.value || !checkedAt.value || !selected.value)) throw new Error('Choose an accessible calendar, or create a personal calendar first. Use “Check Calendar access” to refresh the list.')
  })
}

/** Creation is explicit and retains its URI until the same calendar has been rediscovered. */
async function createCalendar() {
  if (busy.value) return
  createError.value = ''; creating.value = true
  createController = new AbortController()
  try {
    attempt.value ||= newCalendarAttempt(calendarName.value)
    const calendar = await createPersonalCalendar(attempt.value, createController.signal)
    createController.signal.throwIfAborted()
    if (!active) return
    await refresh()
    if (!active) return
    draft.calendarKey = calendar.key
    draft.calendarEnabled = true
    showCreate.value = false; attempt.value = null
    message.value = 'Personal calendar created and selected. Save Calendar to use it for new deadlines.'
  } catch (failure) {
    if (active && failure.name !== 'AbortError') createError.value = failure.message
  } finally { if (active) creating.value = false }
}
onBeforeUnmount(() => { active = false; createController?.abort() })
defineExpose({ refresh })
</script>
<template>
  <ConnectionCard title="Calendar" icon="clock" description="Choose where new deadlines and reminders appear." :badge="badge">
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <p v-if="status && !available" class="inline-warning">Calendar access is unavailable for your account. Ask your administrator to enable Calendar and its calendar service, then check again.</p>
    <template v-if="available || saved.calendarKey">
      <div class="connection-fields">
        <label class="field-control field"><span>Calendar for new dates</span>
          <select v-model="draft.calendarKey" :disabled="busy || !available">
            <option value="">Choose a calendar</option>
            <option v-if="draft.calendarKey && !selected" :value="draft.calendarKey" disabled>Previously selected calendar · unavailable</option>
            <option v-for="calendar in calendars" :key="calendar.key" :value="calendar.key">{{ calendar.name }}{{ calendar.shared ? ' · shared' : ' · personal' }}</option>
          </select>
        </label>
        <p v-if="!loading && available && !calendars.length" class="muted">No writable calendars were found. Create your own below, or ask a calendar owner for write access.</p>
        <p v-if="draft.calendarKey && !selected && !loading" class="inline-warning">Your selected calendar is no longer available for writing. Choose another calendar or pause creation.</p>
        <p v-if="selected?.shared" class="inline-warning">People with access to this shared calendar can see the events and record links created here.</p>
        <label class="checkbox-label"><input v-model="draft.calendarEnabled" type="checkbox" :disabled="busy" />Add new deadlines to this calendar</label>
      </div>
      <div class="connection-actions">
        <NcButton variant="primary" :disabled="busy || !dirty" @click="saveCalendar">{{ saving ? 'Saving Calendar…' : 'Save Calendar' }}</NcButton>
        <NcButton v-if="dirty" variant="tertiary" :disabled="busy" @click="reset">Reset changes</NcButton>
        <span v-if="dirty" class="connection-dirty">Unsaved Calendar changes</span>
      </div>
    </template>
    <p v-if="message" class="success-note" role="status">{{ message }}</p>
    <div class="connection-actions">
      <NcButton variant="secondary" :disabled="busy" @click="refresh"><template #icon><Icon name="refresh" /></template>{{ loading ? 'Checking Calendar…' : 'Check Calendar access' }}</NcButton>
      <NcButton v-if="available" variant="secondary" :disabled="busy" @click="showCreate = !showCreate"><template #icon><Icon name="plus" /></template>{{ showCreate ? 'Close creation form' : 'Create personal calendar' }}</NcButton>
      <a v-if="status?.calendar?.appEnabled" :href="generateUrl('/apps/calendar/')" target="_blank" rel="noopener noreferrer" class="native-app-link">Open Calendar <Icon name="arrow" :size="16" /></a>
    </div>
    <form v-if="showCreate" class="connection-create" @submit.prevent="createCalendar">
      <h4>Create a personal calendar</h4>
      <p class="muted">Creates one calendar in your account. You can manage any future sharing in Calendar.</p>
      <label class="field-control field"><span>Calendar name</span><input v-model="calendarName" type="text" maxlength="255" required :disabled="busy || Boolean(attempt)" /></label>
      <p v-if="createError" class="message error" role="alert">{{ createError }}</p>
      <p v-if="attempt && createError" class="muted">Check creation looks for the same calendar first, so a lost response does not create another one.</p>
      <div class="connection-actions"><NcButton type="submit" variant="primary" :disabled="busy || !calendarName.trim()">{{ creating ? 'Creating or checking…' : attempt ? 'Check creation' : 'Create and select calendar' }}</NcButton></div>
    </form>
    <div class="connection-actions"><NcButton variant="tertiary" :disabled="!available" @click="emit('connections', 'calendar')">Browse or import existing Calendar events</NcButton></div>
    <details class="connection-help"><summary>Calendar sync and pausing</summary><p>Connected dates synchronize both ways while Relations is open and visible. Turn off “Add new deadlines” and save to pause new event creation. Existing imported events keep their own connection. Disconnect or reconnect an individual event from its record’s Calendar panel; the original event is kept. Invitation changes stay in Calendar.</p></details>
  </ConnectionCard>
</template>
