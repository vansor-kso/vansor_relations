<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import Icon from '../Icon.vue'
import RecordPicker from '../forms/RecordPicker.vue'
import MindmapCanvas from './MindmapCanvas.vue'
import MindmapPreview from './MindmapPreview.vue'
import MindmapCollections from './MindmapCollections.vue'
import StakeholderMarker from '../map/StakeholderMarker.vue'
import { namedMindmapGraph, savedMindmaps } from '../../lib/mindmap/collections.js'
import { filterStakeholderGraph, stakeholderGraph } from '../../lib/mindmap/model.js'
import { createMindmapPreview } from '../../lib/mindmap/preview.js'
import { titleCase } from '../../lib/model.js'
import '../../styles/mindmap.css'

const props = defineProps({ records: { type: Array, default: () => [] }, members: { type: Array, default: () => [] }, canEdit: Boolean, selectedId: String, search: { type: String, default: '' }, save: Function, newRecord: Function, busy: Boolean, workspaceId: String })
const emit = defineEmits(['select', 'create', 'connect', 'notify', 'clear-search'])
const kind = ref(''); const role = ref(''); const priority = ref(''); const connectionType = ref('')
const focusId = ref(''); const depth = ref(1); const context = ref(true); const connectedOnly = ref(false)
const showLabels = ref(true); const showList = ref(false); const showFilters = ref(false)
const preview = ref(null); const connectOpen = ref(false); const sourceId = ref(''); const targetId = ref('')
// App.vue opens DetailDrawer whenever selectedId resolves in this same record set.
const drawerOpen = computed(() => Boolean(props.selectedId && props.records.some(record => record.id === props.selectedId)))
const previewController = createMindmapPreview(value => { preview.value = value }, { canShow: () => !drawerOpen.value })
const { show: showPreview, keep: keepPreview, leave: hidePreview, close: closePreview } = previewController
const allGraph = computed(() => stakeholderGraph(props.records, props.members))
const maps = computed(() => savedMindmaps(props.records))
const collectionId = ref('')
const collection = computed(() => maps.value.find(record => record.id === collectionId.value) || null)
const graph = computed(() => namedMindmapGraph(allGraph.value, collection.value))
const visible = computed(() => filterStakeholderGraph(graph.value, { kind: kind.value, role: role.value, priority: priority.value, connectionType: connectionType.value, search: props.search, focusId: focusId.value, depth: depth.value, context: context.value, connectedOnly: connectedOnly.value }))
const roles = computed(() => [...new Set(graph.value.nodes.flatMap(node => node.roles))].sort())
const connectionTypes = computed(() => [...new Set(graph.value.edges.map(edge => edge.label))].sort())
const focusedNode = computed(() => graph.value.nodes.find(node => node.id === focusId.value))
const selectedNode = computed(() => graph.value.nodes.find(node => node.id === props.selectedId))
const previewNode = computed(() => preview.value?.type === 'node' ? visible.value.nodes.find(node => node.id === preview.value.id) : null)
const previewEdge = computed(() => preview.value?.type === 'edge' ? visible.value.edges.find(edge => edge.id === preview.value.id) : null)
const filterCount = computed(() => [kind.value, role.value, priority.value, connectionType.value, connectedOnly.value].filter(Boolean).length)
const bookRecords = computed(() => allGraph.value.nodes.map(node => node.record))

/** Store only the selected view ID; records and membership always come from the server. */
function rememberCollection() {
  try { sessionStorage.setItem(`vansor-mindmap:${props.workspaceId}`, collectionId.value) } catch { /* Optional display preference. */ }
}
function chooseCollection(id) { collectionId.value = id; clearFilters(); emit('clear-search'); rememberCollection() }
watch(() => props.workspaceId, () => {
  try { collectionId.value = sessionStorage.getItem(`vansor-mindmap:${props.workspaceId}`) || '' } catch { collectionId.value = '' }
  clearFilters()
}, { immediate: true })
watch(maps, value => { if (collectionId.value && !value.some(record => record.id === collectionId.value)) chooseCollection('') })

function select(id) { closePreview(); emit('select', id) }
function focus(id) { focusId.value = id; closePreview() }
function clearFilters() { kind.value = ''; role.value = ''; priority.value = ''; connectionType.value = ''; connectedOnly.value = false; focusId.value = ''; closePreview() }
function startConnection(id = '') { closePreview(); sourceId.value = id || selectedNode.value?.id || ''; targetId.value = ''; connectOpen.value = true }
function addConnection() {
  if (!props.canEdit || !sourceId.value || !targetId.value || sourceId.value === targetId.value) return
  emit('connect', { sourceId: sourceId.value, targetId: targetId.value }); connectOpen.value = false
}
watch(() => [props.search, kind.value, role.value, priority.value, connectionType.value], closePreview)
watch(drawerOpen, open => { if (open) closePreview() }, { flush: 'sync' })
watch(() => props.records, () => { if (!graph.value.nodes.some(node => node.id === focusId.value)) focusId.value = '' })
watch(() => props.canEdit, value => { if (!value) connectOpen.value = false })
onBeforeUnmount(previewController.dispose)
</script>

<template>
  <section class="mindmap-workspace" aria-label="Stakeholder mindmap">
    <header class="mindmap-heading">
      <div><h2>Stakeholder mindmap</h2><p>Connect people and organisations. Select a card to see their details and next steps.</p></div>
      <div v-if="canEdit" class="button-row wrap"><NcActions force-menu force-name size="small" variant="secondary" menu-name="Add stakeholder" aria-label="Add stakeholder"><template #icon><Icon name="plus" :size="18" /></template><NcActionButton close-after-click @click="emit('create', 'person')">Person</NcActionButton><NcActionButton close-after-click @click="emit('create', 'organization')">Organisation</NcActionButton></NcActions><NcButton size="small" variant="primary" @click="startConnection()"><template #icon><Icon name="link" :size="18" /></template>Add connection</NcButton></div>
    </header>
    <MindmapCollections :model-value="collectionId" :maps="maps" :records="bookRecords" :selected-id="selectedId" :can-edit="canEdit" :busy="busy" :save="save" :new-record="newRecord" :workspace-id="workspaceId" @update:model-value="chooseCollection" @notify="(message, type) => emit('notify', message, type)" />
    <div class="mindmap-toolbar">
      <div class="mindmap-counts" aria-live="polite"><strong>{{ visible.nodes.length }} of {{ graph.nodes.length }} stakeholders{{ collection ? ` in ${collection.name}` : '' }}</strong><span>{{ visible.edges.length }} {{ visible.edges.length === 1 ? 'connection' : 'connections' }}<template v-if="search && context && visible.nodes.length > visible.matchedCount"> · {{ visible.matchedCount }} search matches</template></span></div>
      <div class="button-row wrap"><NcButton size="small" variant="tertiary" :pressed="showFilters" @click="showFilters = !showFilters"><template #icon><Icon name="filter" :size="18" /></template>Filters{{ filterCount ? ` (${filterCount})` : '' }}</NcButton><NcButton size="small" variant="tertiary" :pressed="showList" @click="showList = !showList">Browse names</NcButton></div>
    </div>
    <div v-if="filterCount && !showFilters" class="mindmap-active-note" role="status">{{ filterCount }} active {{ filterCount === 1 ? 'filter' : 'filters' }}<NcButton size="small" variant="tertiary" @click="clearFilters">Clear filters</NcButton></div>
    <div v-if="showFilters" class="mindmap-filters">
      <label class="field"><span>Stakeholder type</span><select v-model="kind"><option value="">People & organisations</option><option value="person">People</option><option value="organization">Organisations</option></select></label>
      <label class="field"><span>Role</span><select v-model="role"><option value="">All roles</option><option v-for="item in roles" :key="item">{{ item }}</option></select></label>
      <label class="field"><span>Importance</span><select v-model="priority"><option value="">Any importance</option><option v-for="item in ['critical', 'high', 'normal', 'low']" :key="item" :value="item">{{ titleCase(item) }}</option></select></label>
      <label class="field"><span>Connection type</span><select v-model="connectionType"><option value="">All connections</option><option v-for="item in connectionTypes" :key="item">{{ item }}</option></select></label>
      <label class="mindmap-checkbox"><input v-model="showLabels" type="checkbox" />Show connection labels</label>
      <label class="mindmap-checkbox"><input v-model="connectedOnly" type="checkbox" />Connected stakeholders only</label>
      <label v-if="search" class="mindmap-checkbox"><input v-model="context" type="checkbox" />Include neighbours of search matches</label>
      <NcButton size="small" variant="tertiary" @click="clearFilters">Clear filters</NcButton>
    </div>
    <div v-if="focusedNode" class="mindmap-focus-bar"><span>Focused on <strong>{{ focusedNode.name }}</strong></span><label>Connections away <select v-model.number="depth" aria-label="Neighbourhood depth"><option :value="1">One</option><option :value="2">Two</option></select></label><NcButton size="small" variant="tertiary" @click="focusId = ''">{{ collection ? 'Show this mindmap' : 'Show full network' }}</NcButton></div>
    <div v-else-if="selectedNode" class="mindmap-focus-bar"><span>Selected <strong>{{ selectedNode.name }}</strong></span><NcButton size="small" variant="tertiary" @click="focus(selectedNode.id)">Focus network</NcButton><NcButton v-if="canEdit" size="small" variant="tertiary" @click="startConnection(selectedNode.id)">Connect this stakeholder</NcButton></div>
    <form v-if="connectOpen && canEdit" class="mindmap-connect-form" @submit.prevent="addConnection">
      <div class="mindmap-connect-intro"><h3>Connect two stakeholders</h3><p>Choose the people or organisations, then describe their relationship.</p></div>
      <RecordPicker v-model="sourceId" :records="bookRecords" :kinds="['person', 'organization']" label="Connection from" required />
      <RecordPicker v-model="targetId" :records="bookRecords" :kinds="['person', 'organization']" :exclude-ids="[sourceId]" label="Connection to" required />
      <div class="button-row wrap"><NcButton size="small" type="submit" variant="primary" :disabled="!sourceId || !targetId || sourceId === targetId">Describe connection</NcButton><NcButton size="small" variant="tertiary" @click="connectOpen = false">Cancel</NcButton></div>
    </form>
    <div class="mindmap-stage" :class="{ 'has-name-list': showList }" @keydown.esc.stop="closePreview">
      <aside v-if="showList" class="mindmap-name-list" aria-label="Stakeholders in this mindmap"><h3>Browse names</h3><p class="muted">The same people and organisations as your address book.</p><button v-for="node in visible.nodes" :key="node.id" class="mindmap-name-button" :class="{ 'is-selected': node.id === selectedId }" @click="select(node.id)" @mouseenter="showPreview({ type: 'node', id: node.id })" @mouseleave="hidePreview" @focus="showPreview({ type: 'node', id: node.id }, true)" @blur="hidePreview"><StakeholderMarker :record="node.record" :size="30" /><span><strong>{{ node.name }}</strong><small>{{ node.jobTitle || node.type }}<template v-if="node.organization"> · {{ node.organization }}</template></small></span></button></aside>
      <div class="mindmap-graph-area">
        <MindmapCanvas v-if="visible.nodes.length" :graph="visible" :selected-id="selectedId" :preview-id="preview?.id" :show-labels="showLabels" @select="select" @preview="showPreview" @leave="hidePreview" @drag-start="closePreview" />
        <div v-else class="mindmap-empty"><Icon name="users" :size="38" /><h3>{{ collection && !graph.nodes.length ? 'No available stakeholders in this mindmap' : allGraph.nodes.length ? 'No matching stakeholders' : 'Build your stakeholder address book' }}</h3><p>{{ collection && !graph.nodes.length ? 'Edit the starting stakeholders above, or return to the full network.' : allGraph.nodes.length ? 'Clear your filters or search to bring the network back into view.' : 'Add people and organisations, then connect them. A street address is optional for the mindmap.' }}</p><NcButton v-if="graph.nodes.length" variant="secondary" @click="clearFilters(); emit('clear-search')">Clear filters</NcButton><NcButton v-else-if="collection" variant="secondary" @click="chooseCollection('')">Show full network</NcButton><NcButton v-else-if="canEdit" variant="primary" @click="emit('create', 'organization')">Add organisation</NcButton></div>
        <MindmapPreview v-if="!drawerOpen && (previewNode || previewEdge)" :node="previewNode" :edge="previewEdge" :side="preview?.side || 'right'" :can-edit="canEdit" @select="select" @focus="focus" @connect="startConnection" @close="closePreview" @keep="keepPreview" @leave="hidePreview" />
      </div>
    </div>
    <details class="mindmap-help"><summary>Legend & help</summary><div class="mindmap-footer"><span><i class="mindmap-legend-square" /> Organisation</span><span><i class="mindmap-legend-circle" /> Person</span><span>Arrows show connection direction</span><span>Dashed links come from a person’s organisation</span><p>Hover or focus a card or connection for a summary. Select it for the full details, dates, tasks and documents. Named mindmaps save their membership and include new connected records automatically when a connection depth is selected. Card positions are temporary to this view.</p></div></details>
  </section>
</template>
