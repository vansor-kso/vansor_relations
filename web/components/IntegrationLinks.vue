<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from './Icon.vue'
import DeckConnection from './integrations/DeckConnection.vue'
import CalendarConnection from './integrations/CalendarConnection.vue'
import { runtime } from '../lib/api.js'
import { getIntegrationStatus } from '../lib/integrations.js'

const props = defineProps({ record: Object, records: Array, members: Array, canEdit: Boolean })
const emit = defineEmits(['settings', 'notify', 'changed', 'import', 'create'])
const status = ref(null); const error = ref('')
const controller = new AbortController()
onMounted(async () => {
  try { const result = await getIntegrationStatus(controller.signal); controller.signal.throwIfAborted(); status.value = result }
  catch (failure) { if (!controller.signal.aborted) error.value = failure.message }
})
onBeforeUnmount(() => controller.abort())
</script>
<template>
  <section v-if="runtime().mode === 'nextcloud'" class="integration-links">
    <div class="section-line"><h3>Connected apps</h3><NcButton size="small" variant="tertiary" aria-label="Connection settings" @click="emit('settings')"><template #icon><Icon name="settings" /></template></NcButton></div>
    <p v-if="error" class="danger-text" role="alert">{{ error }}</p>
    <p v-if="!status && !error" class="muted">Checking Nextcloud connections…</p>
    <template v-if="status">
      <DeckConnection v-if="status.deck?.available" class="connection-panel" :record="record" :can-edit="canEdit" :members="members || []" @changed="emit('changed', $event)" @notify="emit('notify', $event)" @create="(kind, related) => emit('create', kind, related)" @import="emit('import', 'deck', record)" />
      <p v-else class="muted">Enable Deck in Nextcloud to connect board tasks.</p>
      <CalendarConnection v-if="status.calendar?.available" class="connection-panel" :record="record" :can-edit="canEdit" @changed="emit('changed', $event)" @notify="emit('notify', $event)" @settings="emit('settings')" />
      <p v-else class="muted">Calendar is unavailable for this account.</p>
      <div v-if="canEdit" class="button-row wrap integration-import-actions"><NcButton v-if="status.deck?.available" size="small" variant="tertiary" @click="emit('import', 'deck', record)">Browse Deck</NcButton><NcButton v-if="status.calendar?.available" size="small" variant="tertiary" @click="emit('import', 'calendar', record)">Import Calendar event</NcButton></div>
    </template>
  </section>
</template>
