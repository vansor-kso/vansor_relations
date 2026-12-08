<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import Icon from './Icon.vue'
import MailStatus from './integrations/MailStatus.vue'
import { runtime } from '../lib/api.js'
import { getIntegrationStatus, getCalendars, getDeckBoards, getDeckStacks, saveIntegrationSettings, syncPending } from '../lib/integrations.js'
const props = defineProps({ canEdit: Boolean })
const emit = defineEmits(['notify', 'connections', 'changed'])
const status = ref(null); const calendars = ref([]); const boards = ref([]); const stacks = ref([])
const busy = ref(false); const error = ref(''); const result = ref('')
const settings = reactive({ calendarEnabled: false, calendarKey: '', deckEnabled: false, deckBoardId: null, deckStackId: null, deckAutoLink: false })
const loadedSettings = ref({ ...settings })
const selectedCalendar = computed(() => calendars.value.find(item => item.key === settings.calendarKey))
const items = value => Array.isArray(value) ? value : value?.items || []
let active = true
async function load() {
  if (runtime().mode !== 'nextcloud') return
  busy.value = true; error.value = ''
  try {
    status.value = await getIntegrationStatus(); Object.assign(settings, status.value.settings)
    loadedSettings.value = { ...settings }
    if (status.value.calendar?.available) calendars.value = items(await getCalendars())
    if (status.value.deck?.available) boards.value = items(await getDeckBoards())
    if (settings.deckBoardId && status.value.deck?.available) stacks.value = items(await getDeckStacks(settings.deckBoardId))
  } catch (e) { error.value = e.message }
  finally { busy.value = false }
}
async function chooseBoard() {
  stacks.value = []; settings.deckStackId = null; error.value = ''
  const requestedBoard = settings.deckBoardId
  if (!requestedBoard) return
  try { const result = await getDeckStacks(requestedBoard); if (settings.deckBoardId === requestedBoard) stacks.value = items(result) }
  catch (e) { error.value = e.message }
}
/** The integration adapter validates the selected writable destinations. */
async function save() {
  busy.value = true; error.value = ''; result.value = ''
  try {
    // Send only deliberate edits, preserving a connection created in another tab.
    const changes = Object.fromEntries(Object.entries(settings).filter(([key, value]) => value !== loadedSettings.value[key]))
    const savedStatus = await saveIntegrationSettings(changes)
    if (!active) return
    status.value = savedStatus
    Object.assign(settings, savedStatus.settings)
    loadedSettings.value = { ...settings }
    const synced = await syncPending({ canEdit: props.canEdit })
    if (synced.changedRecordIds?.length) emit('changed')
    if (!active) return
    result.value = synced.failed ? `Connections saved. ${synced.failed} items need review in their record panels.` : 'Connections saved. Record panels show the latest synchronisation status.'
    emit('notify', 'Your Nextcloud connections were saved.')
  } catch (e) { error.value = e.message }
  finally { busy.value = false }
}
async function retry() {
  busy.value = true; error.value = ''; result.value = ''
  try { const synced = await syncPending({ canEdit: props.canEdit }); if (synced.changedRecordIds?.length) emit('changed'); result.value = `Connected work checked. ${synced.failed || 0} items need review in their record panels.` }
  catch (e) { error.value = e.message }
  finally { busy.value = false }
}
onMounted(load)
onBeforeUnmount(() => { active = false })
</script>
<template>
  <section class="settings-card wide integration-settings">
    <div class="section-line"><h2>Files, Calendar & Deck</h2><NcButton v-if="runtime().mode === 'nextcloud'" size="small" variant="tertiary" :disabled="busy" @click="load"><template #icon><Icon name="refresh" /></template>Refresh</NcButton></div>
    <p class="muted">Choose where your documents, dates and tasks appear. These settings are personal to you in this workspace.</p>
    <p v-if="runtime().mode !== 'nextcloud'" class="info-card">Open Relations inside Nextcloud to connect Files, Calendar and Deck.</p>
    <template v-else>
      <p v-if="busy && !status" role="status">Checking available apps…</p>
      <div v-if="status" class="integration-columns">
        <section><h3><Icon name="document" /> Files</h3><p>{{ status.files?.available ? 'Connected to your Nextcloud Files.' : 'Files access is currently unavailable.' }}</p><p class="muted">Choose or upload a file when adding a document to a record.</p><details class="connection-help"><summary>File access</summary><p>File sharing and permissions stay under your control in Nextcloud Files.</p></details></section>
        <section><h3><Icon name="clock" /> Calendar</h3>
          <template v-if="status.calendar?.available">
            <label class="checkbox-label"><input v-model="settings.calendarEnabled" type="checkbox" :disabled="busy" />Add new deadlines to Calendar</label>
            <template v-if="settings.calendarEnabled"><label class="field-control field"><span>Calendar for new dates</span><select v-model="settings.calendarKey" :disabled="busy"><option value="">Choose a writable calendar</option><option v-for="calendar in calendars" :key="calendar.key" :value="calendar.key" :disabled="calendar.writable === false">{{ calendar.name }}{{ calendar.shared ? ' · shared' : '' }}</option></select></label><p v-if="!calendars.length" class="muted">Create a calendar or request write access in Calendar, then refresh.</p><p v-if="selectedCalendar?.shared" class="inline-warning">This calendar is shared. People with access can see the calendar entries created here.</p></template>
          </template>
          <p v-else class="muted">{{ status.calendar?.appEnabled ? 'No Calendar connection is currently available to your account.' : 'Enable the Nextcloud Calendar app to use deadline synchronisation.' }}</p>
          <details class="connection-help"><summary>How Calendar sync works</summary><p>Each new deadline event contains a reminder title and a link to the record. Connected dates synchronize both ways while Relations is open. Import existing events from Deck & Calendar. Invitation changes stay in Calendar.</p></details>
        </section>
        <section><h3><Icon name="tasks" /> Deck</h3>
          <template v-if="status.deck?.available">
            <label class="checkbox-label"><input v-model="settings.deckEnabled" type="checkbox" :disabled="busy" />Connect tasks with Deck</label>
            <template v-if="settings.deckEnabled"><label class="field-control field"><span>Default board</span><select v-model="settings.deckBoardId" :disabled="busy" @change="chooseBoard"><option :value="null">Choose a board</option><option v-for="board in boards" :key="board.id" :value="Number(board.id)">{{ board.title }}</option></select></label><label class="field-control field"><span>Default list</span><select v-model="settings.deckStackId" :disabled="busy || !settings.deckBoardId"><option :value="null">Choose a list</option><option v-for="stack in stacks" :key="stack.id" :value="Number(stack.id)">{{ stack.title }}</option></select></label></template>
            <template v-if="settings.deckEnabled"><label class="checkbox-label"><input v-model="settings.deckAutoLink" type="checkbox" :disabled="busy || !canEdit" />Automatically add my open workspace tasks</label><p v-if="settings.deckAutoLink" class="muted">Adds existing and new open tasks you own to this board while Relations is open. Restricted tasks, tasks linked to restricted records, and tasks with another card stay manual. Board members can see exported task details.</p></template>
            <details class="connection-help"><summary>How Deck connections work</summary><p>Connected tasks exchange titles, descriptions, tags, users, start dates, deadlines and completion both ways while Relations is open. Changes on both sides need review. Add any other task explicitly from its record. Import existing cards from Deck & Calendar. Board sharing stays managed in Deck.</p></details>
          </template>
          <p v-else class="muted">Enable the Nextcloud Deck app and give your account board access to connect cards.</p>
        </section>
      </div>
      <p v-if="error" class="message error" role="alert">{{ error }}</p><p v-if="result" class="success-note" role="status">{{ result }}</p>
      <div v-if="status" class="button-row wrap"><NcButton variant="primary" :disabled="busy || (settings.calendarEnabled && !settings.calendarKey) || (settings.deckEnabled && (!settings.deckBoardId || !settings.deckStackId))" @click="save">{{ busy ? 'Working…' : 'Save connections' }}</NcButton><NcActions force-menu force-name menu-name="More connection actions" aria-label="More connection actions" variant="tertiary"><NcActionButton close-after-click :disabled="busy" @click="retry">Check connected work</NcActionButton><NcActionButton close-after-click @click="emit('connections', 'deck')">Browse Deck boards</NcActionButton><NcActionButton close-after-click @click="emit('connections', 'calendar')">Browse Calendar events</NcActionButton></NcActions></div>
    </template>
    <MailStatus />
  </section>
</template>
