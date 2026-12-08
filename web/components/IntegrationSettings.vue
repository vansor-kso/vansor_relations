<script setup>
import { onBeforeUnmount, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from './Icon.vue'
import CalendarSettings from './integrations/CalendarSettings.vue'
import DeckSettings from './integrations/DeckSettings.vue'
import MailStatus from './integrations/MailStatus.vue'
import { runtime } from '../lib/api.js'
import { syncPending } from '../lib/integrations.js'

const props = defineProps({ canEdit: Boolean })
const emit = defineEmits(['notify', 'connections', 'changed'])
const syncing = ref(false); const error = ref(''); const result = ref('')
let active = true

/** Checking access is read-only; this separate action explicitly runs connected-record synchronization. */
async function synchronize() {
  if (syncing.value || !props.canEdit) return
  syncing.value = true; error.value = ''; result.value = ''
  try {
    const checked = await syncPending({ canEdit: props.canEdit })
    if (!active) return
    if (checked.changedRecordIds?.length) emit('changed')
    result.value = checked.failed
      ? `Sync finished with ${checked.failed} items needing review. Open their Calendar or Deck record panels for the reason and recovery actions.`
      : 'Connected work checked. Record panels show each connection’s latest synchronization state.'
  } catch (failure) {
    if (active && failure.name !== 'AbortError') error.value = failure.message
  } finally { if (active) syncing.value = false }
}
onBeforeUnmount(() => { active = false })
</script>
<template>
  <section class="integration-settings" aria-label="Calendar, Deck and Mail connections">
    <p v-if="runtime().mode !== 'nextcloud'" class="info-card">Open Relations inside Nextcloud to connect Calendar, Deck and Mail.</p>
    <template v-else>
      <div class="connection-intro"><h2>Calendar, Deck & Mail</h2><p class="muted">These choices are personal to you in this workspace. Check each app, choose your destination and save that connection.</p></div>
      <CalendarSettings @notify="emit('notify', $event)" @connections="emit('connections', $event)" />
      <DeckSettings :can-edit="canEdit" @notify="emit('notify', $event)" @connections="emit('connections', $event)" />
      <MailStatus />
      <section class="connection-sync" aria-labelledby="connection-sync-heading">
        <div><h3 id="connection-sync-heading">Keep connected work up to date</h3><p class="muted">Calendar and Deck synchronize while Relations is open and visible. Reopening the app checks linked work again. Changing a destination does not grant access or change sharing in another app.</p></div>
        <div class="connection-sync__actions"><NcButton variant="secondary" :disabled="syncing || !canEdit" @click="synchronize"><template #icon><Icon name="refresh" /></template>{{ syncing ? 'Synchronizing…' : 'Sync connected work now' }}</NcButton></div>
        <p v-if="!canEdit" class="muted">Your workspace role can view connections. An editable role is required to synchronize record changes.</p>
        <p v-if="error" class="message error" role="alert">{{ error }}</p><p v-if="result" class="success-note" role="status">{{ result }}</p>
      </section>
    </template>
  </section>
</template>
<style scoped>
.integration-settings { display: grid; gap: 18px; min-width: 0; width: 100%; }
.connection-intro h2 { margin: 0 0 7px; }
.connection-intro p { margin: 0; line-height: 1.5; }
.connection-sync { display: grid; gap: 12px; padding: 18px 20px; border: 1px solid var(--color-border); border-radius: 12px; background: var(--color-background-hover); }
.connection-sync h3 { margin: 0 0 7px; font-size: 16px; }
.connection-sync p { margin: 0; line-height: 1.5; }
.connection-sync__actions { display: flex; flex-wrap: wrap; gap: 9px; }
</style>
