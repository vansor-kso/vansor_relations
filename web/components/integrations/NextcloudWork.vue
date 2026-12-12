<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { generateUrl } from '@nextcloud/router'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import DeckImport from './DeckImport.vue'
import CalendarImport from './CalendarImport.vue'
import { runtime } from '../../lib/api.js'
import { overdue, references } from '../../lib/model.js'
import { isOpenFollowup } from '../../lib/stakeholders.js'
import { taskScheduleLabel } from '../../lib/task-display.js'
import { syncPending } from '../../lib/integrations.js'
import '../../styles/connected-work.css'

const props = defineProps({ records: Array, members: Array, canEdit: Boolean, initialApp: String, relatedRecord: Object })
const emit = defineEmits(['imported', 'changed', 'notify', 'settings', 'create', 'select', 'navigate', 'clear-context'])
const activeApp = ref(props.initialApp === 'calendar' ? 'calendar' : 'deck')
const syncing = ref(false); const syncMessage = ref(''); const syncError = ref('')
let mounted = true
const tasks = computed(() => (props.records || []).filter(isOpenFollowup)
  .filter(record => !props.relatedRecord || references(record).includes(props.relatedRecord.id))
  .sort((a, b) => Date.parse(a.data.dueAt || '9999-12-31') - Date.parse(b.data.dueAt || '9999-12-31') || a.name.localeCompare(b.name)))
const overdueTasks = computed(() => tasks.value.filter(overdue))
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
watch(() => props.initialApp, value => { if (['deck', 'calendar'].includes(value)) activeApp.value = value })
onBeforeUnmount(() => { mounted = false })
</script>
<template>
  <section class="page-section connected-work-page">
    <header class="page-heading"><div><h2>Work · Deck &amp; Calendar</h2><p>Track the next action, plan its date and connect it to your board or calendar.</p></div><div class="button-row wrap"><NcButton v-if="canEdit" variant="secondary" @click="emit('create', 'task', relatedRecord)"><template #icon><Icon name="plus" /></template>New task</NcButton><NcButton variant="tertiary" @click="emit('settings')">Connection settings</NcButton></div></header>
    <div class="work-summary-cards"><button @click="emit('navigate', 'tasks')"><strong>{{ tasks.length }}</strong><span>Open tasks{{ relatedRecord ? ' for this record' : '' }}</span></button><button @click="emit('navigate', 'deadlines')"><strong>{{ overdueTasks.length }}</strong><span>Overdue tasks · review dates</span></button><button @click="emit('navigate', 'projects')"><Icon name="layers" /><span>Projects and delivery</span></button></div>
    <section v-if="tasks.length" class="work-next-actions" aria-label="Next open tasks"><h3>Next actions</h3><button v-for="task in tasks.slice(0, 5)" :key="task.id" @click="emit('select', task.id)"><strong>{{ task.name }}</strong><time v-if="task.data.dueAt" :datetime="task.data.dueAt">{{ taskScheduleLabel(task.data.dueAt) }}</time><span v-else>No date set</span></button><NcButton v-if="tasks.length > 5" variant="tertiary" size="small" @click="emit('navigate', 'tasks')">View all tasks</NcButton></section>
    <p v-if="runtime().mode !== 'nextcloud'" class="info-card">Open Workspace inside Nextcloud to work with your Deck boards and calendars.</p>
    <template v-else>
      <div v-if="relatedRecord" class="connected-context"><span>Connect imported work to <strong>{{ relatedRecord.name }}</strong></span><NcButton size="small" variant="tertiary" @click="emit('clear-context')">Clear selection</NcButton></div>
      <nav class="connected-app-tabs" aria-label="Nextcloud app"><NcButton :pressed="activeApp === 'deck'" variant="tertiary" @click="activeApp = 'deck'"><template #icon><Icon name="tasks" /></template>Deck boards</NcButton><NcButton :pressed="activeApp === 'calendar'" variant="tertiary" @click="activeApp = 'calendar'"><template #icon><Icon name="clock" /></template>Calendar events</NcButton><NcButton v-if="canEdit" :disabled="syncing" variant="secondary" @click="synchronize"><template #icon><Icon name="refresh" /></template>{{ syncing ? 'Synchronizing…' : 'Sync connected work' }}</NcButton><a :href="generateUrl(activeApp === 'deck' ? '/apps/deck/' : '/apps/calendar/')" target="_blank" rel="noopener noreferrer" class="native-app-link">Open {{ activeApp === 'deck' ? 'Deck' : 'Calendar' }} <Icon name="arrow" :size="16" /></a></nav>
      <p v-if="syncError" class="message error" role="alert">{{ syncError }}</p><p v-if="syncMessage" role="status">{{ syncMessage }}</p>
      <DeckImport v-if="activeApp === 'deck'" :records="records" :members="members" :can-edit="canEdit" :related-record="relatedRecord" @imported="emit('imported', $event)" @changed="emit('changed', $event)" @notify="(message, type) => emit('notify', message, type)" />
      <CalendarImport v-else :records="records" :members="members" :can-edit="canEdit" :related-record="relatedRecord" @imported="emit('imported', $event)" @notify="(message, type) => emit('notify', message, type)" />
      <p class="page-footnote">Linked work is checked while Workspace is open. Checks resume when you return.</p><details class="connection-help"><summary>About sharing and access</summary><p>Connected records keep their own access rules. Deck board sharing and Calendar sharing are managed in those apps.</p></details>
    </template>
  </section>
</template>
<style scoped>
.work-summary-cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:12px; margin-block:18px; }
.work-summary-cards button { display:grid; gap:8px; padding:16px; text-align:left; border:1px solid var(--color-border); border-radius:12px; background:var(--color-main-background); color:var(--color-main-text); }.work-summary-cards strong { font-size:26px; }
.work-next-actions { border:1px solid var(--color-border); border-radius:12px; padding:16px; margin-bottom:18px; }.work-next-actions > button { display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; width:100%; padding:10px 0; border:0; border-bottom:1px solid var(--color-border); background:transparent; color:var(--color-main-text); text-align:left; }.work-next-actions span,.work-next-actions time { color:var(--color-text-maxcontrast); }
</style>
