<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import RecordPicker from '../forms/RecordPicker.vue'
import { MINDMAP_VIEW_TYPE, normalizeMindmapViewData } from '../../../shared/mindmap-views.js'

const props = defineProps({ modelValue: String, maps: Array, records: Array, selectedId: String, canEdit: Boolean, busy: Boolean, save: Function, newRecord: Function, workspaceId: String })
const emit = defineEmits(['update:modelValue', 'notify'])
const draft = ref(null); const error = ref(''); const saving = ref(false)
let generation = 0
const current = computed(() => props.maps.find(record => record.id === props.modelValue))
const available = computed(() => new Set(props.records.filter(record => ['organization', 'person'].includes(record.kind)).map(record => record.id)))
const unavailableCount = computed(() => (draft.value?.data.relatedIds || []).filter(id => !available.value.has(id)).length)

/** Editing retains the opening revision; a concurrent edit must be resolved rather than overwritten. */
function begin(existing = null) {
  error.value = ''
  draft.value = existing ? JSON.parse(JSON.stringify(existing)) : props.newRecord('view')
  if (!existing) Object.assign(draft.value, { name: '', data: { viewType: MINDMAP_VIEW_TYPE, description: '', relatedIds: available.value.has(props.selectedId) ? [props.selectedId] : [], filters: { mindmapDepth: 0 } } })
}
function close() { draft.value = null; error.value = ''; saving.value = false; generation++ }
function choose(id) { close(); emit('update:modelValue', id) }
async function submit(archiving = false) {
  if (!props.canEdit || !draft.value || saving.value) return
  error.value = ''
  const record = JSON.parse(JSON.stringify(draft.value)); const scope = generation
  try {
    record.name = record.name.trim()
    if (!record.name || record.name.length > 255) throw new Error('Give this mindmap a name of at most 255 characters.')
    if (!archiving && unavailableCount.value) throw new Error('Remove unavailable starting stakeholders before saving.')
    record.data = normalizeMindmapViewData(record.data)
    if (archiving) record.status = 'archived'
    saving.value = true
    const saved = await props.save(record)
    if (scope !== generation || !saved) return
    draft.value = null
    emit('update:modelValue', archiving ? '' : saved.id)
    emit('notify', archiving ? 'Mindmap archived. Its stakeholders and connections are unchanged.' : 'Mindmap saved. Its stakeholders remain connected to the address book.')
  } catch (failure) { if (scope === generation) error.value = failure.message || 'The mindmap could not be saved.' }
  finally { if (scope === generation) saving.value = false }
}
watch(() => props.workspaceId, () => { close(); saving.value = false })
watch(() => props.canEdit, allowed => { if (!allowed) close() })
watch(() => props.maps, maps => {
  if (draft.value?.id && !maps.some(record => record.id === draft.value.id)) close()
})
onBeforeUnmount(() => { generation++ })
</script>

<template>
  <div class="mindmap-collections">
    <div class="mindmap-collection-toolbar">
      <label class="mindmap-collection-select"><span>View</span><select :value="modelValue || ''" aria-label="Choose stakeholder mindmap" :disabled="saving" @change="choose($event.target.value)"><option value="">Full network</option><option v-for="record in maps" :key="record.id" :value="record.id">{{ record.name }}</option></select></label>
      <div v-if="canEdit && save && newRecord" class="button-row wrap"><NcButton v-if="current" size="small" variant="tertiary" :disabled="saving || busy" @click="begin(current)">Edit mindmap</NcButton><NcButton size="small" variant="secondary" :disabled="saving || busy" @click="begin()"><template #icon><Icon name="plus" :size="18" /></template>New mindmap</NcButton></div>
    </div>
    <p v-if="current && !draft" class="mindmap-collection-description">{{ current.data.description || 'A saved selection from your stakeholder address book.' }}<span v-if="current.data.filters?.mindmapDepth"> Includes stakeholders up to {{ current.data.filters.mindmapDepth }} {{ current.data.filters.mindmapDepth === 1 ? 'connection' : 'connections' }} away.</span></p>
    <form v-if="draft" class="mindmap-collection-editor" aria-label="Edit named mindmap" @submit.prevent="submit()">
      <div class="mindmap-collection-editor-heading"><h3>{{ draft.id ? 'Edit mindmap' : 'Create a mindmap' }}</h3><p>Choose existing stakeholders. Their records and connections remain shared with the full network.</p></div>
      <label class="field"><span>Mindmap name</span><input v-model="draft.name" required maxlength="255" placeholder="For example, Research partners or Project team" :disabled="saving" /></label>
      <label class="field"><span>Description <small>(optional)</small></span><input v-model="draft.data.description" maxlength="4000" placeholder="What this group is for" :disabled="saving" /></label>
      <div class="mindmap-members-picker"><RecordPicker v-model="draft.data.relatedIds" :records="records" :kinds="['person', 'organization']" label="Starting stakeholders" multiple required :disabled="saving" helper-text="Select up to 100 people or organisations. Choose an organisation and include its connections to follow its network automatically." /></div>
      <label class="field"><span>Include</span><select v-model.number="draft.data.filters.mindmapDepth" :disabled="saving"><option :value="0">Selected stakeholders only</option><option :value="1">Also one connection away</option><option :value="2">Also two connections away</option></select></label>
      <p class="mindmap-collection-permissions">Saved mindmaps keep existing record permissions. Adding a person here does not grant anyone access to their record.</p>
      <p v-if="error" class="mindmap-collection-error" role="alert">{{ error }}</p>
      <div class="button-row wrap mindmap-collection-actions"><NcButton type="submit" variant="primary" :disabled="saving || busy">{{ saving ? 'Saving…' : 'Save mindmap' }}</NcButton><NcButton variant="tertiary" :disabled="saving" @click="close">Cancel</NcButton><NcButton v-if="draft.id" variant="tertiary" :disabled="saving || busy" @click="submit(true)">Archive mindmap</NcButton></div>
    </form>
  </div>
</template>
