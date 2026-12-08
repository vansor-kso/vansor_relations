<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import NcContent from '@nextcloud/vue/components/NcContent'
import NcAppNavigation from '@nextcloud/vue/components/NcAppNavigation'
import NcAppNavigationItem from '@nextcloud/vue/components/NcAppNavigationItem'
import NcAppContent from '@nextcloud/vue/components/NcAppContent'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import Icon from './components/Icon.vue'
import WorkspaceBrand from './components/WorkspaceBrand.vue'
import MapView from './components/MapView.vue'
import DirectoryView from './components/DirectoryView.vue'
import DetailDrawer from './components/DetailDrawer.vue'
import RecordForm from './components/RecordForm.vue'
import WorkflowView from './components/WorkflowView.vue'
import DeadlinesView from './components/DeadlinesView.vue'
import ReportsView from './components/ReportsView.vue'
import SettingsView from './components/SettingsView.vue'
import ReviewView from './components/ReviewView.vue'
import ImportDialog from './components/ImportDialog.vue'
import FundingWorkspace from './components/funding/FundingWorkspace.vue'
import PriorityWizard from './components/funding/PriorityWizard.vue'
import OverviewView from './components/overview/OverviewView.vue'
import ProductsView from './components/products/ProductsView.vue'
import NextcloudWork from './components/integrations/NextcloudWork.vue'
import StakeholderMindmap from './components/mindmap/StakeholderMindmap.vue'
import { isWorkspaceAbort, useWorkspace } from './composables/useWorkspace.js'
import { downloadExport, runtime } from './lib/api.js'
import { syncPending, stopIntegrationSync, subscribeIntegrationUpdates } from './lib/integrations.js'
import { directoryIndex, matchesDirectoryDetails } from './lib/directory.js'
import { DATE_TODAY, DEFAULT_ROLES, isDone, isLocated, lastContact, overdue, references } from './lib/model.js'
import { buildStakeholderDeadlineIndex, matchesDeadlineRange } from './lib/map/deadlines.js'
import { filterMapFunding, withinMapBounds } from './lib/map/layers.js'
import { existingAssessment } from './lib/funding/priorities.js'
import { PRIMARY_NAVIGATION, STAKEHOLDER_VIEWS, VALID_VIEWS, WORK_VIEWS, sectionForView, searchContextForView, resolveView, fundingViewForFilters } from './lib/navigation.js'

const { boot, records, loading, error, busy, notices, capped, canEdit, canManage, byId, load, loadRecords, applyServerRecord, refreshAccess: refreshWorkspaceAccess, stopRequests, save, archive, remove, toggleTask, notify, newRecord } = useWorkspace()
const kindForView = { tasks: 'task', activity: 'interaction', pipeline: 'opportunity', projects: 'project', agreements: 'agreement', documents: 'document', relationships: 'relationship' }
const validViews = VALID_VIEWS
const initialRoute = window.location.hash.slice(1).split('/')
const view = ref(validViews.includes(initialRoute[0]) ? resolveView(initialRoute[0]) : 'overview')
const selectedId = ref(initialRoute[1] || null); const search = ref('')
const draft = ref(null); const formSession = ref(0); const showImport = ref(false)
const priorityDraft = ref(null); const prioritySession = ref(0)
const connectionInterrupted = ref(false)
const fundingMode = computed(() => view.value.startsWith('funding-'))
const stakeholderMode = computed(() => STAKEHOLDER_VIEWS.includes(view.value))
const currentSection = computed(() => sectionForView(view.value))
const workMode = computed(() => currentSection.value === 'work')
const fundingEntryFilters = ref(null)
const integrationApp = ref('deck'); const integrationContextId = ref(null)
const integrationContext = computed(() => byId.value.get(integrationContextId.value) || null)
const searchLabel = computed(() => view.value === 'overview' ? 'Search your workspace' : view.value === 'map' ? 'Search stakeholders and funding' : view.value === 'products' ? 'Search products and ideas' : fundingMode.value ? 'Search funding' : workMode.value ? 'Search work' : 'Search your network')
const showSearch = computed(() => !['settings', 'review', 'reports', 'nextcloud-work'].includes(view.value))
const importKind = computed(() => view.value === 'products' ? 'initiative' : fundingMode.value ? 'funding' : view.value === 'people' ? 'person' : kindForView[view.value] || 'organization')
const emptyFilters = () => ({ mapLayers: ['stakeholders', 'funding'], fundingStage: '', fundingType: '', role: '', tag: '', priority: '', ownerId: '', region: '', quality: '', withinMap: false, entityKind: 'all', addressBookKind: '', deadlineMode: 'all', deadlineYear: String(Number(DATE_TODAY().slice(0, 4)) + 1), deadlineFrom: '', deadlineTo: '', deadlineIncludeCompleted: false })
const filters = ref({ ...emptyFilters(), ...(initialRoute[0] === 'funding-map' ? { mapLayers: ['funding'] } : {}) })
const bounds = ref(null); const targetBounds = ref(null); const searchInput = ref(null)
let permissionInterval; let refreshingAccess = false
const selected = computed(() => byId.value.get(selectedId.value))
const currentTitle = computed(() => PRIMARY_NAVIGATION.find(item => item.section === currentSection.value)?.label || ({ review: 'Feedback', reports: 'Network health', settings: 'Settings' })[view.value] || 'Relations')
const savedViews = computed(() => records.value.filter(r => r.kind === 'view' && r.status !== 'archived' && r.data.viewType !== 'stakeholder-mindmap'))
const allRoles = computed(() => [...new Set([...(boot.value?.settings?.roles || DEFAULT_ROLES), ...records.value.filter(r => ['organization', 'person'].includes(r.kind)).flatMap(r => r.roles || [])])])
const dueCount = computed(() => records.value.filter(overdue).length)
const searchedRecords = computed(() => {
  const query = search.value.toLowerCase().trim()
  return records.value.filter(r => !query || `${r.name} ${r.roles?.join(' ')} ${r.tags?.join(' ')} ${JSON.stringify(r.data)}`.toLowerCase().includes(query))
})
const visibleFunding = computed(() => filterMapFunding(searchedRecords.value, filters.value, bounds.value))
const directoryLookup = computed(() => directoryIndex(records.value))
const deadlineIndex = computed(() => buildStakeholderDeadlineIndex(records.value))
const visibleEntities = computed(() => {
  const type = view.value === 'people' ? 'person' : view.value === 'address-book' ? filters.value.addressBookKind || 'all' : view.value === 'map' ? filters.value.entityKind : 'organization'
  const sites = records.value.filter(r => isLocated(r) && r.status !== 'archived')
  return searchedRecords.value.filter(record => {
    if (type === 'all' ? !['organization', 'person'].includes(record.kind) : record.kind !== type) return false
    const archivedOnly = filters.value.quality === 'archived' || filters.value.status === 'archived'
    if (archivedOnly ? record.status !== 'archived' : record.status === 'archived') return false
    if (view.value === 'map' && record.status === 'cancelled') return false
    if (filters.value.role && !record.roles?.includes(filters.value.role)) return false
    if (filters.value.priority && record.priority !== filters.value.priority) return false
    if (filters.value.ownerId && record.ownerId !== filters.value.ownerId) return false
    if (!matchesDirectoryDetails(record, filters.value, directoryLookup.value)) return false
    if (!matchesDeadlineRange(record, deadlineIndex.value, filters.value)) return false
    const ownSites = sites.filter(site => (site.data.organizationId || site.data.personId) === record.id)
    if (filters.value.quality === 'unlocated' && ownSites.length) return false
    if (filters.value.quality === 'unverified' && record.data.verifiedAt) return false
    if (filters.value.quality === 'stale') {
      const last = lastContact(record.id, records.value)
      if (last && Date.now() - new Date(last).getTime() <= (boot.value?.settings?.staleDays || 60) * 86400000) return false
    }
    if (filters.value.quality === 'no-followup' && records.value.some(r => r.kind === 'task' && !isDone(r) && r.status !== 'archived' && references(r).includes(record.id))) return false
    if (filters.value.withinMap && bounds.value) {
      const b = bounds.value
      if (!ownSites.some(site => withinMapBounds(site.data.latitude, site.data.longitude, b))) return false
    }
    return true
  })
})
function navigate(id) {
  if (id === 'funding-map') filters.value = { ...emptyFilters(), mapLayers: ['funding'] }
  const target = resolveView(id)
  if (target === 'map' && (filters.value.status === 'archived' || filters.value.quality === 'archived')) {
    filters.value = { ...filters.value, status: filters.value.status === 'archived' ? '' : filters.value.status, quality: filters.value.quality === 'archived' ? '' : filters.value.quality }
    notify('Map shows active records. The archived-record filter has been cleared; archived records remain in the address book.')
  }
  if (view.value !== target) selectedId.value = null
  view.value = target
}
/** Overview shortcuts open a real filtered workspace, without changing saved records. */
function showFunding(filters = {}) { fundingEntryFilters.value = { ...filters }; search.value = ''; navigate(fundingViewForFilters(filters)) }
function showConnections(app = 'deck', related = null) { integrationApp.value = app; integrationContextId.value = related?.id || null; search.value = ''; navigate('nextcloud-work') }
async function connectedImported(record) { if (await refreshRecords()) { selectedId.value = record?.id || null; notify('Imported work is connected to its original Nextcloud item.') } }
function select(id) { selectedId.value = id }
function create(kind, related = null, options = {}) {
  if (!canEdit.value) return
  if (kind === 'initiative') { assess(related, options.initiativeType); return }
  draft.value = newRecord(kind, related)
  if (['opportunity', 'agreement', 'project', 'funding'].includes(kind)) draft.value.data.currency = boot.value?.settings?.defaultCurrency || 'EUR'
  if (kind === 'site' && related?.kind === 'person') { draft.value.data.personId = related.id; draft.value.data.organizationId = '' }
  if (kind === 'feedback') draft.value.data.screen = currentTitle.value
  if (kind === 'interaction' && related?.data?.doNotContact) { draft.value.data.channel = 'note'; draft.value.data.completed = false }
  if (related && !['view', 'feedback'].includes(kind) && !references(draft.value).includes(related.id)) draft.value.data.relatedIds = [...new Set([...(draft.value.data.relatedIds || []), related.id])]
}
/** Graph links use the same editable relationship records as every other view. */
function connectStakeholders({ sourceId, targetId } = {}) {
  if (!canEdit.value) return
  const source = byId.value.get(sourceId); const target = byId.value.get(targetId)
  const isStakeholder = record => record && ['organization', 'person'].includes(record.kind)
  create('relationship', isStakeholder(source) ? source : null)
  if (isStakeholder(target) && target.id !== source?.id) draft.value.data.targetId = target.id
  if (isStakeholder(source) && isStakeholder(target)) draft.value.name = `${source.name} · ${target.name}`
}
/** Funding decisions reuse their existing assessment and retain one canonical link. */
function assess(record = null, initiativeType = '') {
  if (!canEdit.value) return
  const existing = existingAssessment(record, records.value)
  priorityDraft.value = existing ? JSON.parse(JSON.stringify(existing)) : newRecord('initiative', record)
  if (!existing) { priorityDraft.value.name = record?.kind === 'funding' ? record.name : ''; priorityDraft.value.data.currency = record?.data?.currency || boot.value?.settings?.defaultCurrency || 'EUR' }
  if (!existing && !record && ['product', 'idea', 'theme', 'funding'].includes(initiativeType)) priorityDraft.value.data.initiativeType = initiativeType
  prioritySession.value++
}
/** Detailed edits expose ownership, access and scheduling; assessment actions keep the guided flow. */
function edit(record) { if (!canEdit.value) return; draft.value = JSON.parse(JSON.stringify(record)); formSession.value++ }
function prioritySaved(record) { priorityDraft.value = null; navigate(record.data.initiativeType === 'funding' ? 'funding-priorities' : 'products'); selectedId.value = record.id; notify('Assessment saved. Your priorities have been updated.') }
function saved(record, options = {}) { draft.value = null; if (record.kind !== 'view') selectedId.value = record.id; if (options.addAnother) create(record.kind) }
function showDirectory(quality = '') { filters.value = { ...emptyFilters(), quality }; search.value = ''; navigate('address-book') }
async function exportRecords(format) { try { await downloadExport(format); notify(`${format.toUpperCase()} export downloaded.`) } catch (e) { if (!isWorkspaceAbort(e)) notify(e.message, 'error') } }
async function imported(count) { showImport.value = false; if (await refreshRecords()) notify(`${count} records imported.`) }
async function moveStage(record, stage) { try { await save({ ...record, data: { ...record.data, stage } }) } catch (e) { if (!isWorkspaceAbort(e)) notify(e.message, 'error') } }
async function resolveFeedback(record) { try { await save({ ...record, status: record.data.resolved ? 'open' : 'completed', data: { ...record.data, resolved: !record.data.resolved } }) } catch (e) { if (!isWorkspaceAbort(e)) notify(e.message, 'error') } }
async function switchWorkspace(id) { stopIntegrationSync(); selectedId.value = null; draft.value = null; priorityDraft.value = null; search.value = ''; fundingEntryFilters.value = null; integrationContextId.value = null; filters.value = emptyFilters(); await load(id) }
function saveView() { create('view'); draft.value.name = `${currentTitle.value} view`; draft.value.data = { viewType: ['map', 'pipeline'].includes(view.value) ? view.value : 'directory', filters: { ...filters.value, search: search.value, ...(view.value === 'address-book' ? { addressBookView: true } : {}) }, mapBounds: bounds.value } }
function applyView(record) { filters.value = { ...emptyFilters(), ...record.data.filters }; targetBounds.value = record.data.mapBounds; navigate(record.data.viewType === 'directory' && record.data.filters?.addressBookView ? 'address-book' : record.data.viewType || 'map'); search.value = record.data.filters?.search || '' }
function shortcut(event) {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || draft.value || priorityDraft.value || showImport.value) return
  if (event.key === '/' && showSearch.value) { event.preventDefault(); searchInput.value?.focus() }
  if (event.key === 'Escape') { selectedId.value = null }
  if (event.key.toLowerCase() === 'n' && !event.ctrlKey && !event.metaKey) create(view.value === 'products' ? 'initiative' : fundingMode.value ? view.value === 'funding-priorities' ? 'initiative' : 'funding' : view.value === 'people' ? 'person' : (workMode.value ? kindForView[view.value] || 'task' : '') || 'organization')
}
function hashChange() { const route = window.location.hash.slice(1).split('/'); if (validViews.includes(route[0])) { navigate(route[0]); selectedId.value = route[1] || null } }
async function refreshAccess() {
  if (document.visibilityState !== 'visible' || !boot.value || loading.value || busy.value || refreshingAccess) return
  refreshingAccess = true
  try {
    const access = await refreshWorkspaceAccess()
    connectionInterrupted.value = false
    syncConnections()
    if (priorityDraft.value && (!access.capabilities.canEdit || (priorityDraft.value.id && !byId.value.has(priorityDraft.value.id)))) { priorityDraft.value = null; notify('Your access to this assessment changed. The editor was closed.', 'error') }
    if (draft.value && (!access.capabilities.canEdit || (draft.value.id && !byId.value.has(draft.value.id)))) {
      draft.value = null
      notify('Your access to the open draft changed, so the editor was closed.', 'error')
    }
  } catch (e) {
    if (isWorkspaceAbort(e)) return
    if ([401, 403, 404].includes(e.status)) {
      connectionInterrupted.value = false
      records.value = []; draft.value = null; priorityDraft.value = null; selectedId.value = null; boot.value = null
      error.value = 'Your session or workspace access changed. Refresh the workspace to continue.'
    } else {
      connectionInterrupted.value = true
    }
  }
  finally { refreshingAccess = false }
}
/** Ignore cancelled reads from a replaced workspace, including event-driven refreshes. */
async function refreshRecords() {
  try { await loadRecords(); connectionInterrupted.value = false; return true }
  catch (failure) { if (!isWorkspaceAbort(failure)) notify(failure.message, 'error'); return false }
}
function onVisibility() { if (document.visibilityState === 'visible') refreshAccess() }
/** Integrations are optional and synchronise after saved state changes while this app is open. */
function fundingRemindersSaved(value) {
  boot.value.settings.fundingReminders = value
  syncConnections(records.value.filter(record => record.kind === 'funding').map(record => record.id))
}
function syncConnections(recordIds = []) {
  if (runtime().mode !== 'nextcloud' || !boot.value || loading.value || document.visibilityState !== 'visible') return
  const workspaceId = boot.value.workspace.id
  syncPending({ canEdit: canEdit.value, recordIds }).then(result => { if (result.changedRecordIds?.length && boot.value?.workspace.id === workspaceId) refreshRecords() }).catch(() => { /* Per-record status and retry controls show connection failures. */ })
}
// Panels and canonical task counts must see the same acknowledged record before
// unrelated records finish their potentially lengthy Calendar/Deck scan.
const unsubscribeIntegrationRecords = subscribeIntegrationUpdates((id, update) => {
  if (!update?.changed || !boot.value || loading.value) return
  if (update.record) applyServerRecord(update.record)
  else void refreshRecords()
})
async function toggleMilestone(item) {
  const record = byId.value.get(item.recordId); if (!record) return
  const milestones = (record.data.milestones || []).map((milestone, index) => (item.milestoneId ? milestone.id === item.milestoneId : index === item.milestoneIndex) ? { ...milestone, done: !milestone.done } : milestone)
  try { await save({ ...record, data: { ...record.data, milestones } }) } catch (e) { if (!isWorkspaceAbort(e)) notify(e.message, 'error') }
}
/** Complete only the chosen named date and preserve its stable Calendar identity. */
async function toggleScheduledDate(item) {
  const record = byId.value.get(item.recordId); if (!record || !canEdit.value) return
  const scheduledDates = (record.data.scheduledDates || []).map(date => date.id === item.scheduledDateId ? { ...date, completed: !date.completed } : date)
  try { await save({ ...record, data: { ...record.data, scheduledDates } }) } catch (e) { if (!isWorkspaceAbort(e)) notify(e.message, 'error') }
}
/** Recreate editor state for each new draft, including successive Add another saves. */
watch(draft, () => { formSession.value += 1 })
watch(() => records.value.map(record => [record.id, record.revision]), (current, previous) => {
  if (loading.value || !boot.value) return
  const before = new Map(previous || []); const after = new Map(current)
  const changed = current.filter(([id, revision]) => before.get(id) !== revision).map(([id]) => id)
  for (const [id] of before) if (!after.has(id)) changed.push(id)
  if (changed.length) syncConnections(changed)
})
watch(loading, value => { if (!value) syncConnections() })
/** A network query must not silently filter a different primary portfolio. */
watch(view, (current, previous) => { if (searchContextForView(current) !== searchContextForView(previous)) search.value = '' }, { flush: 'sync' })
watch([view, selectedId], () => { window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${view.value}${selectedId.value ? `/${selectedId.value}` : ''}`) })
watch(records, () => { if (!loading.value && selectedId.value && !byId.value.has(selectedId.value)) selectedId.value = null })
onMounted(() => { load(); window.addEventListener('keydown', shortcut); window.addEventListener('hashchange', hashChange); window.addEventListener('focus', refreshAccess); document.addEventListener('visibilitychange', onVisibility); permissionInterval = setInterval(refreshAccess, 60000); if (runtime().mode !== 'nextcloud') document.body.style.margin = '0' })
onBeforeUnmount(() => { unsubscribeIntegrationRecords(); stopIntegrationSync(); stopRequests(); window.removeEventListener('keydown', shortcut); window.removeEventListener('hashchange', hashChange); window.removeEventListener('focus', refreshAccess); document.removeEventListener('visibilitychange', onVisibility); clearInterval(permissionInterval) })
</script>

<template>
  <NcContent app-name="vansor_relations" class="vansor-root" :class="[runtime().mode === 'nextcloud' ? 'native' : 'review', { 'has-drawer': selected }]">
    <NcAppNavigation aria-label="Relations navigation" class="relations-navigation">
      <div class="relations-navigation-top">
        <WorkspaceBrand :branding="boot?.settings?.branding" :workspace-name="boot?.workspace?.name || 'Relations'" />
      </div>
      <template #list>
        <NcAppNavigationItem v-for="item in PRIMARY_NAVIGATION" :key="item.id" :name="item.label" :href="`#${item.id}`" :active="currentSection === item.section" @click.prevent="navigate(item.id)">
          <template #icon><Icon :name="item.icon" :size="20" /></template>
          <template v-if="item.section === 'work' && dueCount" #counter><span class="navigation-count" :title="`${dueCount} overdue records`">{{ dueCount }}</span></template>
        </NcAppNavigationItem>
      </template>
      <template #footer>
        <NcActions force-menu force-name wide variant="tertiary" menu-name="More tools" aria-label="More tools">
          <template #icon><Icon name="layers" :size="20" /></template>
          <NcActionButton close-after-click @click="navigate('reports')"><template #icon><Icon name="chart" /></template>Network health</NcActionButton>
          <NcActionButton close-after-click @click="navigate('review')"><template #icon><Icon name="message" /></template>Feedback & release</NcActionButton>
        </NcActions>
        <NcButton wide variant="tertiary" alignment="start" @click="navigate('settings')"><template #icon><Icon name="settings" :size="20" /></template>Settings</NcButton>
      </template>
    </NcAppNavigation>
    <NcAppContent class="relations-content" :page-heading="currentTitle">
      <header class="relations-toolbar">
        <h1 aria-hidden="true">{{ currentTitle }}</h1>
        <NcTextField v-if="showSearch" ref="searchInput" v-model="search" class="relations-search" type="search" :label="searchLabel" :placeholder="searchLabel" :show-trailing-button="Boolean(search)" trailing-button-icon="close" @trailing-button-click="search = ''"><template #icon><Icon name="search" :size="20" /></template></NcTextField>
        <NcButton class="relations-refresh" variant="tertiary" aria-label="Refresh records" :disabled="loading" @click="refreshRecords().then(done => { if (done) notify('Records refreshed.') })"><template #icon><Icon name="refresh" :size="20" /></template></NcButton>
      </header>
      <div v-if="runtime().mode === 'review'" class="review-banner vansor-ui"><span>Standalone interface review · fictional records</span><button class="text-button" @click="navigate('review')">Release status</button></div>
      <div v-if="capped" class="capacity-banner" role="status">Showing the first 10,000 accessible records. Use a server export for the complete dataset.</div>
      <div v-if="connectionInterrupted && boot" class="capacity-banner connection-banner vansor-ui" role="status"><span>Connection interrupted. Showing the last loaded records; we’ll retry automatically.</span><NcButton variant="secondary" size="small" @click="refreshAccess">Retry connection</NcButton></div>
      <div v-if="loading" class="app-loading vansor-ui"><NcLoadingIcon :size="48" /><h2>Loading relations</h2><p>Opening your workspace and permitted records…</p></div>
      <div v-else-if="error" class="app-error vansor-ui"><Icon name="alert" :size="38" /><h2>We couldn’t open the workspace</h2><p>{{ error }}</p><NcButton variant="primary" @click="load()">Try again</NcButton></div>
      <template v-else-if="boot">
        <div v-if="stakeholderMode" class="section-navigation vansor-ui">
          <nav aria-label="Stakeholder view">
            <NcButton :pressed="['address-book','directory','people'].includes(view)" variant="tertiary" @click="navigate('address-book')"><template #icon><Icon name="addressbook" /></template>Address book</NcButton>
            <NcButton :pressed="view === 'stakeholder-mindmap'" variant="tertiary" @click="navigate('stakeholder-mindmap')"><template #icon><Icon name="network" /></template>Mindmap</NcButton>
          </nav>
          <NcActions v-if="view !== 'stakeholder-mindmap'" force-menu force-name menu-name="Saved views" aria-label="Saved views" variant="tertiary" size="small">
            <template #icon><Icon name="layers" :size="18" /></template>
            <NcActionButton close-after-click v-for="item in savedViews" :key="item.id" @click="applyView(item)">{{ item.name }}</NcActionButton>
            <NcActionButton close-after-click v-if="canEdit" @click="saveView()">Save current view</NcActionButton>
            <NcActionButton close-after-click v-if="!savedViews.length && !canEdit" disabled>No saved views</NcActionButton>
          </NcActions>
        </div>
        <div v-if="workMode" class="section-navigation work-navigation vansor-ui">
          <label for="work-view">Show <select id="work-view" :value="view" @change="navigate($event.target.value)"><option v-for="item in WORK_VIEWS" :key="item.id" :value="item.id">{{ item.label }}</option></select></label>
          <span>Plan work, track dates and keep the related records together.</span>
          <NcButton v-if="canEdit && kindForView[view]" variant="tertiary" size="small" @click="showImport = true"><template #icon><Icon name="upload" :size="18" /></template>Import CSV</NcButton>
        </div>
        <div class="view-content vansor-ui" :class="{ 'map-content': view === 'map' }">
          <OverviewView v-if="view === 'overview'" :key="boot.workspace.id" :records="searchedRecords" :all-records="records" :settings="boot.settings" :user="boot.user" :can-edit="canEdit" :search="search" @navigate="navigate" @funding="showFunding" @directory="showDirectory" @select="select" @create="create" @assess="assess" />
          <ProductsView v-else-if="view === 'products'" :records="searchedRecords" :all-records="records" :weights="boot.settings.priorityWeights" :rubric="boot.settings.productPriorityRubric" :can-manage="canManage" :can-edit="canEdit" :selected-id="selectedId" @select="select" @create="create" @assess="assess" @edit="edit" @import="showImport = true" @rubric="boot.settings.productPriorityRubric = $event" @notify="notify" />
          <MapView v-else-if="view === 'map'" :records="records" :entities="visibleEntities" :funding-records="visibleFunding" :current-bounds="bounds" :filters="filters" :members="boot.members || []" :roles="allRoles" :selected-id="selectedId" :can-edit="canEdit" :target-bounds="targetBounds" :saved-views="savedViews" @import="showImport = true" @save-view="saveView" @apply-view="applyView" @select="select" @filter="filters = $event" @create="create" @bounds="bounds = $event" @directory="showDirectory" />
          <StakeholderMindmap v-else-if="view === 'stakeholder-mindmap'" :key="boot.workspace.id" :records="records" :members="boot.members || []" :can-edit="canEdit" :selected-id="selectedId" :search="search" :save="save" :new-record="newRecord" :busy="busy" :workspace-id="boot.workspace.id" @notify="notify" @clear-search="search = ''" @select="select" @create="create" @connect="connectStakeholders" />
          <DirectoryView v-else-if="['address-book','directory','people'].includes(view)" :key="view" :records="records" :entities="visibleEntities" :kind="view === 'address-book' ? 'all' : view === 'people' ? 'person' : 'organization'" :filters="filters" :members="boot.members || []" :roles="allRoles" :can-edit="canEdit" :selected-id="selectedId" :save="save" :can-export="boot.capabilities.canExport" @notify="notify" @select="select" @create="create" @filter="filters = $event" @import="showImport = true" />
          <FundingWorkspace :save="save" :busy="busy" v-else-if="fundingMode" :key="boot.workspace.id" :view="view" :records="searchedRecords" :all-records="records" :selected-id="selectedId" :can-edit="canEdit" :can-manage="canManage" :weights="boot.settings.priorityWeights" :reminders="boot.settings.fundingReminders" :search="search" :initial-filters="fundingEntryFilters" @navigate="navigate" @select="select" @create="create" @edit="edit" @assess="assess" @import="showImport = true" @weights="boot.settings.priorityWeights = $event" @reminders="fundingRemindersSaved" @rubric="boot.settings.productPriorityRubric = $event" @notify="notify" />
          <NextcloudWork v-else-if="view === 'nextcloud-work'" :key="boot.workspace.id" :records="records" :members="boot.members || []" :can-edit="canEdit" :initial-app="integrationApp" :related-record="integrationContext" @imported="connectedImported" @changed="refreshRecords" @notify="notify" @settings="navigate('settings')" @create="create" @select="select" @clear-context="integrationContextId = null" />
          <DeadlinesView v-else-if="view === 'deadlines'" :records="searchedRecords" :members="boot.members || []" :user-id="boot.user.id" :can-edit="canEdit" :busy="busy" @select="select" @edit="edit" @create="create" @toggle-task="toggleTask" @milestone="toggleMilestone" @scheduled-date="toggleScheduledDate" @settings="navigate('settings')" />
          <WorkflowView v-else-if="kindForView[view]" :records="searchedRecords" :all-records="records" :members="boot.members || []" :kind="kindForView[view]" :can-edit="canEdit" :busy="busy" @select="select" @create="create" @toggle-task="toggleTask" @move-stage="moveStage" />
          <ReportsView v-else-if="view === 'reports'" :records="records" :settings="boot.settings" :can-export="boot.capabilities.canExport" @directory="showDirectory" @select="select" @export="exportRecords" @notify="notify" />
          <SettingsView v-else-if="view === 'settings'" :key="boot.workspace.id" :boot="boot" :records="records" @notify="notify" @settings="boot.settings = $event" @members="boot.members = $event" @refresh="refreshRecords" @access-updated="refreshAccess" @import="showImport = true" @export="exportRecords" @switch-workspace="switchWorkspace" @connections="showConnections" />
          <ReviewView v-else-if="view === 'review'" :records="records" :boot="boot" :can-edit="canEdit" :busy="busy" @create="create" @select="select" @resolve="resolveFeedback" />
        </div>
      </template>
    </NcAppContent>
    <DetailDrawer v-if="selected" :record="selected" :records="records" :members="boot?.members || []" :can-edit="canEdit" :busy="busy" :remove="remove" :save="save" @settings="navigate('settings')" @close="selectedId = null" @edit="edit" @create="create" @assess="assess" @select="select" @toggle-task="toggleTask" @archive="archive" @removed="selectedId = null" @changed="refreshRecords" @import="showConnections" @notify="notify" />
    <RecordForm v-if="draft" :key="formSession" :record="draft" :records="records" :members="boot?.members || []" :settings="boot?.settings || {}" :busy="busy" :save="save" :can-manage-access="canManage || !draft.id || draft.ownerId === boot?.user?.id" @close="draft = null" @saved="saved" />
    <PriorityWizard v-if="priorityDraft" :key="prioritySession" :record="priorityDraft" :records="records" :settings="boot?.settings" :weights="boot?.settings?.priorityWeights" :busy="busy" :save="save" @close="priorityDraft = null" @saved="prioritySaved" />
    <ImportDialog v-if="showImport" :records="records" :initial-kind="importKind" :settings="boot?.settings || {}" :records-capped="capped" :workspace-id="boot?.workspace?.id" @refresh="refreshRecords" @close="showImport = false" @imported="imported" />
    <div class="toast-stack vansor-ui" aria-live="polite"><div v-for="notice in notices" :key="notice.id" class="toast" :class="notice.type"><Icon :name="notice.type === 'error' ? 'alert' : 'check'" :size="20" /><span>{{ notice.message }}</span><button class="icon-button" aria-label="Dismiss message" @click="notices = notices.filter(n => n.id !== notice.id)"><Icon name="close" :size="20" /></button></div></div>
  </NcContent>
</template>
