<script setup>
import { ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import DeckImport from './DeckImport.vue'
import CalendarImport from './CalendarImport.vue'
import { runtime } from '../../lib/api.js'
import '../../styles/connected-work.css'

const props = defineProps({ records: Array, members: Array, canEdit: Boolean, initialApp: String, relatedRecord: Object })
const emit = defineEmits(['imported', 'changed', 'notify', 'settings', 'create', 'select', 'clear-context'])
const activeApp = ref(props.initialApp === 'calendar' ? 'calendar' : 'deck')
watch(() => props.initialApp, value => { if (['deck', 'calendar'].includes(value)) activeApp.value = value })
</script>
<template>
  <section class="page-section connected-work-page">
    <header class="page-heading"><div><h2>Deck & Calendar</h2><p>Choose an app, then bring its tasks or events into Relations.</p></div><div class="button-row wrap"><NcButton v-if="canEdit" variant="secondary" @click="emit('create', 'task', relatedRecord)"><template #icon><Icon name="plus" /></template>New task</NcButton><NcButton variant="tertiary" @click="emit('settings')">Connection settings</NcButton></div></header>
    <p v-if="runtime().mode !== 'nextcloud'" class="info-card">Open Relations inside Nextcloud to work with your Deck boards and calendars.</p>
    <template v-else>
      <div v-if="relatedRecord" class="connected-context"><span>Connect imported work to <strong>{{ relatedRecord.name }}</strong></span><NcButton size="small" variant="tertiary" @click="emit('clear-context')">Clear selection</NcButton></div>
      <nav class="connected-app-tabs" aria-label="Nextcloud app"><NcButton :pressed="activeApp === 'deck'" variant="tertiary" @click="activeApp = 'deck'"><template #icon><Icon name="tasks" /></template>Deck boards</NcButton><NcButton :pressed="activeApp === 'calendar'" variant="tertiary" @click="activeApp = 'calendar'"><template #icon><Icon name="clock" /></template>Calendar events</NcButton></nav>
      <DeckImport v-if="activeApp === 'deck'" :records="records" :members="members" :can-edit="canEdit" :related-record="relatedRecord" @imported="emit('imported', $event)" @changed="emit('changed', $event)" @notify="(message, type) => emit('notify', message, type)" />
      <CalendarImport v-else :records="records" :members="members" :can-edit="canEdit" :related-record="relatedRecord" @imported="emit('imported', $event)" @notify="(message, type) => emit('notify', message, type)" />
      <p class="page-footnote">Linked work is checked while Relations is open. Checks resume when you return.</p><details class="connection-help"><summary>About sharing and access</summary><p>Connected records keep their own access rules. Deck board sharing and Calendar sharing are managed in those apps.</p></details>
    </template>
  </section>
</template>
