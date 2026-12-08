<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { api } from '../../lib/api.js'
import { syncCalendarConnection } from '../../lib/integrations/calendar.js'
import { subscribeIntegrationUpdates } from '../../lib/integrations.js'

const props = defineProps({ record: Object, canEdit: Boolean })
const emit = defineEmits(['changed', 'notify', 'settings'])
const state = ref(null); const error = ref(''); const busy = ref(false)
let controller = new AbortController()
let readController = null; let readGeneration = 0; let refreshQueued = false

/** Supersede stale reads independently, without cancelling a write or its acknowledgement. */
async function load({ duringAction = false, preserveError = false } = {}) {
  if (busy.value && !duringAction) { refreshQueued = true; return }
  refreshQueued = false
  readController?.abort(); readController = new AbortController()
  const signal = readController.signal; const scope = controller.signal; const request = ++readGeneration; const id = props.record.id
  if (!preserveError) error.value = ''
  const current = () => !signal.aborted && !scope.aborted && request === readGeneration
  try {
    const result = await api(`/integrations/records/${encodeURIComponent(id)}/calendar/exchange`, { signal })
    if (current()) state.value = result
  } catch (failure) {
    if (current()) {
      if ([401, 403, 404].includes(failure.status)) state.value = null
      if (!preserveError || !error.value) error.value = failure.message
    }
  }
}
/** Keep manual actions exclusive; background refreshes wait for their final acknowledgement. */
function beginAction() {
  readController?.abort(); readGeneration++
  busy.value = true; error.value = ''
}
function finishAction(signal) {
  if (signal.aborted) return
  busy.value = false
  if (refreshQueued) void load({ preserveError: Boolean(error.value) })
}
async function sync(direction = 'auto') {
  if (busy.value || !props.canEdit) return
  const signal = controller.signal; const id = props.record.id
  beginAction()
  try {
    const result = await syncCalendarConnection(id, signal, direction)
    signal.throwIfAborted()
    if (result.changed && result.record) emit('changed', result.record)
    await load({ duringAction: true })
    signal.throwIfAborted()
    if (result.status === 'error') error.value = result.error
    else if (!['conflict', 'disconnected', 'paused'].includes(result.status)) emit('notify', 'Calendar connection updated.')
  } catch (failure) {
    if (!signal.aborted) { error.value = failure.message; await load({ duringAction: true, preserveError: true }) }
  } finally { finishAction(signal) }
}
async function connection(connect) {
  if (busy.value || !props.canEdit) return
  const signal = controller.signal; const id = props.record.id; const revision = props.record.revision
  beginAction()
  try {
    await api(`/integrations/records/${encodeURIComponent(id)}/calendar/${connect ? 'reconnect' : 'disconnect'}`, { signal, method: 'POST', body: { revision } })
    signal.throwIfAborted(); await load({ duringAction: true }); signal.throwIfAborted()
    emit('notify', connect ? 'Calendar connection resumed.' : 'Calendar disconnected. The event and record were kept.')
  } catch (failure) {
    if (!signal.aborted) { error.value = failure.message; await load({ duringAction: true, preserveError: true }) }
  } finally { finishAction(signal) }
}
watch(() => [props.record.id, props.record.revision], ([id], previous) => {
  if (!previous || id !== previous[0]) {
    controller.abort(); controller = new AbortController(); readController?.abort(); readGeneration++
    state.value = null; error.value = ''; busy.value = false; refreshQueued = false
  }
  void load()
}, { immediate: true })
const unsubscribe = subscribeIntegrationUpdates(id => { if (id === props.record.id) void load() })
onBeforeUnmount(() => { unsubscribe(); controller.abort(); readController?.abort(); readGeneration++ })
</script>

<template>
  <section class="calendar-connection">
    <h4>Calendar</h4>
    <p v-if="!state && !error" class="muted">Checking Calendar connection…</p>
    <div v-if="state && !state.events?.length && !state.suppressed">
      <p class="muted">{{ state.hasDeadline ? 'Connect this record’s confirmed deadlines to Calendar.' : 'Add a confirmed deadline or review date to this record to create a Calendar event.' }}</p>
      <p v-if="!state.creationEnabled" class="muted">Choose a calendar in Connection settings to enable deadline creation. Existing Calendar events can also be imported as connected tasks.</p>
      <div v-if="canEdit" class="button-row wrap"><NcButton size="small" variant="secondary" @click="emit('settings')">Connection settings</NcButton><NcButton v-if="state.creationEnabled && state.hasDeadline" size="small" variant="primary" :disabled="busy" @click="sync('auto')">{{ busy ? 'Connecting…' : 'Add to Calendar' }}</NcButton></div>
    </div>
    <div v-if="state?.events?.length">
      <p class="muted">{{ state.events.length }} linked Calendar {{ state.events.length === 1 ? 'event' : 'events' }} · Changes are checked while Relations is open.</p>
      <ul class="calendar-linked-events"><li v-for="event in state.events" :key="event.url">{{ event.name }} <small>{{ event.imported ? 'Imported event' : 'Connected deadline' }}</small></li></ul>
      <p v-if="state.error" class="danger-text" role="alert">{{ state.error }}</p>
      <div v-if="canEdit" class="button-row wrap">
        <NcButton size="small" variant="secondary" :disabled="busy" @click="sync('auto')">{{ busy ? 'Checking Calendar…' : 'Sync Calendar' }}</NcButton>
        <template v-if="state.status === 'conflict'"><NcButton size="small" variant="secondary" :disabled="busy" @click="sync('pull')">Use Calendar changes</NcButton><NcButton size="small" variant="secondary" :disabled="busy" @click="sync('push')">Use Relations changes</NcButton></template>
        <NcButton size="small" variant="tertiary" :disabled="busy" @click="connection(false)">Disconnect Calendar</NcButton>
      </div>
      <p v-if="state.status === 'conflict'" class="muted">These choices replace only the fields this connection maps. Invitations and recurring series stay managed in Calendar.</p>
    </div>
    <div v-if="state?.suppressed"><p class="muted">Calendar disconnected. The event and this record are kept, and automatic sync is paused for this record.</p><NcButton v-if="canEdit" size="small" variant="secondary" :disabled="busy" @click="connection(true)">Reconnect Calendar</NcButton></div>
    <p v-if="error" class="danger-text" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.calendar-connection h4 { margin-block: 0 .6rem; font-size: 16px; line-height: 1.5; font-weight: 600; }
.calendar-linked-events { padding-inline-start: 1.2rem; margin-block: .6rem; }
.calendar-linked-events li { margin-block: .4rem; overflow-wrap: anywhere; }
.calendar-linked-events small { display: block; color: var(--color-text-maxcontrast); }
</style>
