<script setup>
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import RecordPicker from './forms/RecordPicker.vue'
import StakeholderMarker from './map/StakeholderMarker.vue'
import Icon from './Icon.vue'
import { KIND_LABELS, references } from '../lib/model.js'
const props = defineProps({ record: Object, records: Array, canEdit: Boolean, save: Function, busy: Boolean })
const emit = defineEmits(['select', 'create', 'notify'])
const search = ref(''); const selectedIds = ref([]); const adding = ref(false)
const outgoing = computed(() => new Set(references(props.record)))
const connections = computed(() => props.records.filter(item => item.id !== props.record.id && (outgoing.value.has(item.id) || references(item).includes(props.record.id)))
  .filter(item => item.name.toLowerCase().includes(search.value.toLowerCase())).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)))
/** Only canonical links are updated; record ACL and optimistic revision checks stay on the server. */
async function addLinks() {
  if (!selectedIds.value.length) return
  try { await props.save({ ...props.record, data: { ...props.record.data, relatedIds: [...new Set([...(props.record.data.relatedIds || []), ...selectedIds.value])] } }); selectedIds.value = []; adding.value = false }
  catch (e) { emit('notify', e.message, 'error') }
}
function description(item) {
  if (item.kind === 'relationship') return `${item.data.relationshipType || 'Connected'} · ${item.data.sourceId === props.record.id ? 'Outgoing' : 'Incoming'}`
  return `${KIND_LABELS[item.kind]} · ${outgoing.value.has(item.id) ? 'Linked from this record' : 'Links to this record'}`
}
</script>
<template>
  <section class="connection-panel">
    <div class="section-line"><h3>Connected records <span class="muted">{{ connections.length }}</span></h3><NcButton v-if="canEdit" size="small" variant="tertiary" @click="adding = !adding"><template #icon><Icon name="plus" /></template>Link existing</NcButton></div>
    <p class="muted">Link the people, organisations and work related to this record.</p>
    <div v-if="adding" class="connection-add"><RecordPicker v-model="selectedIds" :records="records" :exclude-ids="[record.id, ...outgoing]" multiple label="Records to connect" /><NcButton size="small" variant="primary" :disabled="busy || !selectedIds.length" @click="addLinks">Add links</NcButton></div>
    <NcTextField v-if="connections.length > 5 || search" v-model="search" type="search" label="Search connections" placeholder="Search connections" />
    <button v-for="item in connections" :key="item.id" class="linked-record" @click="emit('select', item.id)"><StakeholderMarker v-if="['organization', 'person'].includes(item.kind)" :record="item" :size="30" /><Icon v-else :name="item.kind === 'site' ? 'pin' : item.kind === 'document' ? 'document' : 'link'" /><span><strong>{{ item.name }}</strong><small>{{ description(item) }}</small></span><Icon name="chevron" :size="16" /></button>
    <p v-if="!connections.length" class="muted">No matching connections yet.</p>
    <div v-if="canEdit" class="button-row wrap"><NcActions force-menu force-name menu-name="Add related work" aria-label="Add related work" variant="secondary" size="small"><NcActionButton close-after-click @click="emit('create', 'relationship', record)">Describe a connection</NcActionButton><NcActionButton close-after-click @click="emit('create', 'document', record)">Link document</NcActionButton><NcActionButton close-after-click @click="emit('create', 'task', record)">Add follow-up</NcActionButton></NcActions></div>
  </section>
</template>

<style scoped>
.connection-panel > .section-line { flex-wrap: wrap; gap: 8px; }
.connection-panel > .section-line h3 { display: flex; align-items: baseline; gap: 6px; }
.connection-panel > .section-line > button { flex-shrink: 0; }
</style>
