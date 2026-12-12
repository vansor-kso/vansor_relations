<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { generateUrl } from '@nextcloud/router'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import DeckImport from './DeckImport.vue'
import CalendarImport from './CalendarImport.vue'
import { runtime } from '../../lib/api.js'
import TaskInbox from './TaskInbox.vue'
import { getIntegrationStatus, syncPending } from '../../lib/integrations.js'
import '../../styles/connected-work.css'

const props = defineProps({ records: Array, members: Array, userId: String, busy: Boolean, canEdit: Boolean, initialApp: String, relatedRecord: Object })
const emit = defineEmits(['imported', 'changed', 'notify', 'settings', 'create', 'select', 'navigate', 'clear-context', 'edit', 'complete'])
const activeApp = ref(props.initialApp === 'calendar' ? 'calendar' : 'deck')
const syncing = ref(false); const syncMessage = ref(''); const syncError = ref('')
let mounted = true
const status = ref(null)
const connectionError = ref('')
const controller = new AbortController()

/** Check per-account app availability before mounting an optional importer. */
async function checkConnections() {
  if (runtime().mode !== 'nextcloud') return
  connectionError.value = ''
  try {
    const result = await getIntegrationStatus(controller.signal)
    if (!mounted) return
    status.value = result
    if (!result[activeApp.value]?.available) activeApp.value = result.deck?.available ? 'deck' : 'calendar'
  } catch (error) {
    if (mounted) connectionError.value = error.message
  }
}
onMounted(checkConnections)
/** Use the existing serialized connector queue and report partial failures explicitly. */
async function synchronize() {
  if (!props.canEdit || syncing.value || runtime().mode !== 'nextcloud') return
  syncing.value = true; syncMessage.value = ''; syncError.value = ''
  try {
    const result = await syncPending({ canEdit: props.canEdit })
    if (!mounted) return
    if (result.changedRecordIds?.length) emit('changed')
    syncMessage.value = result.failed ? `${result.failed} items need attention. Open the linked record to review its connection.` : 'Connected work checked. Each record shows its latest sync status.'
  } catch (error) { if (mounted && error.name !== 'AbortError') syncError.value = error.message }
  finally { if (mounted) syncing.value = false }
}
watch(() => props.initialApp, value => { if (['deck', 'calendar'].includes(value) && status.value?.[value]?.available) activeApp.value = value })
onBeforeUnmount(() => { mounted = false; controller.abort() })
</script>
<template>
  <section class="page-section connected-work-page">
    <header class="page-heading"><div><h2>Work · Deck &amp; Calendar</h2><p>Track the next action, plan its date and connect it to your board or calendar.</p></div><div class="button-row wrap"><NcButton v-if="canEdit" variant="secondary" @click="emit('create', 'task', relatedRecord)"><template #icon><Icon name="plus" /></template>New task</NcButton><NcButton variant="tertiary" @click="emit('settings')">Connection settings</NcButton></div></header>
    <TaskInbox :records="records" :context-id="relatedRecord?.id" :user-id="userId" :members="members" :can-edit="canEdit" :busy="busy"
      @select="emit('select', $event)" @edit="(task, section) => emit('edit', task, section)" @complete="emit('complete', $event)" />
    <p v-if="runtime().mode !== 'nextcloud'" class="info-card">Open Workspace inside Nextcloud to work with your Deck boards and calendars.</p>
    <template v-else>
      <div v-if="relatedRecord" class="connected-context"><span>Connect imported work to <strong>{{ relatedRecord.name }}</strong></span><NcButton size="small" variant="tertiary" @click="emit('clear-context')">Clear selection</NcButton></div>
      <p v-if="connectionError" role="alert">{{ connectionError }} <NcButton size="small" @click="checkConnections">Check again</NcButton></p>
      <p v-else-if="!status" role="status">Checking available Nextcloud apps…</p>
      <p v-else-if="!status.deck?.available && !status.calendar?.available" class="info-card">You can manage tasks here. Ask an administrator to enable Deck or calendar access to import work.</p>
      <template v-else>
      <nav class="connected-app-tabs" aria-label="Nextcloud app"><NcButton v-if="status.deck?.available" :pressed="activeApp === 'deck'" variant="tertiary" @click="activeApp = 'deck'"><template #icon><Icon name="tasks" /></template>Deck boards</NcButton><NcButton v-if="status.calendar?.available" :pressed="activeApp === 'calendar'" variant="tertiary" @click="activeApp = 'calendar'"><template #icon><Icon name="clock" /></template>Calendar events</NcButton><NcButton v-if="canEdit" :disabled="syncing" variant="secondary" @click="synchronize"><template #icon><Icon name="refresh" /></template>{{ syncing ? 'Synchronizing…' : 'Sync connected work' }}</NcButton><a v-if="activeApp === 'deck' || status.calendar?.appEnabled" :href="generateUrl(activeApp === 'deck' ? '/apps/deck/' : '/apps/calendar/')" target="_blank" rel="noopener noreferrer" class="native-app-link">Open {{ activeApp === 'deck' ? 'Deck' : 'Calendar' }} <Icon name="arrow" :size="16" /></a></nav>
      <p v-if="syncError" class="message error" role="alert">{{ syncError }}</p><p v-if="syncMessage" role="status">{{ syncMessage }}</p>
      <DeckImport v-if="activeApp === 'deck'" :records="records" :members="members" :can-edit="canEdit" :related-record="relatedRecord" @imported="emit('imported', $event)" @changed="emit('changed', $event)" @notify="(message, type) => emit('notify', message, type)" />
      <CalendarImport v-else :records="records" :members="members" :can-edit="canEdit" :related-record="relatedRecord" @imported="emit('imported', $event)" @notify="(message, type) => emit('notify', message, type)" />
      </template>
      <p class="page-footnote">Linked work is checked while Workspace is open. Checks resume when you return.</p><details class="connection-help"><summary>About sharing and access</summary><p>Connected records keep their own access rules. Deck board sharing and Calendar sharing are managed in those apps.</p></details>
    </template>
  </section>
</template>
