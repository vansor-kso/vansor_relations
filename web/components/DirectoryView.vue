<script setup>
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import { computed, ref, watch } from 'vue'
import { uniqueTags } from '../lib/tags.js'
import Icon from './Icon.vue'
import StakeholderMarker from './map/StakeholderMarker.vue'
import { dateLabel, roleColor, titleCase } from '../lib/model.js'
import { directoryCsv, directoryIndex, matchesDirectoryDetails, sortDirectory } from '../lib/directory.js'
import { deadlineRange } from '../lib/map/deadlines.js'
import '../styles/directory.css'

const props = defineProps({ records: Array, entities: Array, kind: String, filters: Object, members: Array, roles: Array, canEdit: Boolean, canExport: Boolean, selectedId: String, save: Function })
const emit = defineEmits(['select', 'create', 'filter', 'import', 'notify'])
const directoryTitle = computed(() => props.kind === 'all' ? 'Address book' : props.kind === 'person' ? 'People' : 'Organisations')
const sort = ref('name'); const page = ref(1); const pageSize = ref(25)
const advanced = ref(false); const selectionMode = ref(false)
const selected = ref([]); const applying = ref(false); const bulkField = ref('priority'); const bulkValue = ref('')
const columns = ref(['contactDetails', 'relationship', 'followup'])
const columnOptions = { contactDetails: 'Contact details', relationship: 'Relationship', followup: 'Next step', location: 'Location / company', importance: 'Importance', owner: 'Owner', contact: 'Last contact', email: 'Email', phone: 'Phone', tags: 'Tags', status: 'Status' }
const index = computed(() => directoryIndex(props.records))
const rows = computed(() => sortDirectory(props.entities.filter(record => matchesDirectoryDetails(record, props.filters, index.value)), sort.value, index.value))
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize.value)))
const currentPage = computed(() => Math.min(page.value, pageCount.value))
const visible = computed(() => rows.value.slice((currentPage.value - 1) * pageSize.value, currentPage.value * pageSize.value))
const selectedRecords = computed(() => rows.value.filter(record => selected.value.includes(record.id)))
const allPageSelected = computed(() => visible.value.length > 0 && visible.value.every(record => selected.value.includes(record.id)))
const canSelect = computed(() => props.canEdit || props.canExport)
const unique = values => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b))
const countries = computed(() => unique(props.records.filter(record => record.kind === 'site').map(record => record.data?.country)))
const belongsToDirectory = record => props.kind === 'all' ? ['organization', 'person'].includes(record.kind) : record.kind === props.kind
const industries = computed(() => unique(props.records.filter(belongsToDirectory).map(record => record.data?.industry)))
const tags = computed(() => uniqueTags(props.records.filter(belongsToDirectory).flatMap(record => record.tags || [])).sort((a, b) => a.localeCompare(b)))
const advancedFilterKeys = ['priority', 'ownerId', 'quality', 'country', 'industry', 'status']
const activeFilterKeys = ['role', 'tag', 'addressBookKind', ...advancedFilterKeys]
const inheritedMapFilter = computed(() => Boolean(props.filters.withinMap || (props.filters.deadlineMode && props.filters.deadlineMode !== 'all')))
const advancedCount = computed(() => advancedFilterKeys.filter(key => props.filters[key]).length)
const mapFilterLabel = computed(() => {
  const dates = deadlineRange(props.filters)
  return [props.filters.withinMap ? 'Current map area' : '', dates.active ? `Deadlines: ${dates.error || dates.label}` : ''].filter(Boolean).join(' · ')
})
const hasFilters = computed(() => activeFilterKeys.some(key => props.filters[key]) || inheritedMapFilter.value || Boolean(props.filters.chartSelection))
const locations = id => index.value.sites.get(id) || []
const tableStyle = computed(() => ({ '--directory-min-width': columns.value.length > 3 ? `${280 + columns.value.length * 145}px` : '100%' }))

/** Resolve only accessible contact and location data already present in the workspace. */
function locationLabel(record) {
  if (record.kind === 'person') return index.value.byId.get(record.data?.organizationId)?.name || 'Independent contact'
  const site = locations(record.id)[0]
  return site ? [site.data.city, site.data.country].filter(Boolean).join(', ') || site.name : 'Location to add'
}
function setFilter(key, value) { page.value = 1; emit('filter', { ...props.filters, [key]: value }) }
function clearFilters() {
  page.value = 1
  emit('filter', { ...props.filters, ...Object.fromEntries(activeFilterKeys.map(key => [key, ''])), chartSelection: null, withinMap: false, deadlineMode: 'all', deadlineFrom: '', deadlineTo: '', deadlineIncludeCompleted: false })
}
/** Clear only filters carried over from the map, preserving the directory choices. */
function clearMapFilters() {
  page.value = 1
  emit('filter', { ...props.filters, withinMap: false, deadlineMode: 'all', deadlineFrom: '', deadlineTo: '', deadlineIncludeCompleted: false })
}
function toggleSelection() { selectionMode.value = !selectionMode.value; selected.value = [] }
function togglePage() {
  const ids = new Set(visible.value.map(record => record.id))
  selected.value = allPageSelected.value ? selected.value.filter(id => !ids.has(id)) : [...new Set([...selected.value, ...ids])]
}
/** Preserve revisions and report partial failures without overwriting concurrent edits. */
async function applyBulk() {
  if (!props.canEdit || !props.save || !bulkValue.value || applying.value || selected.value.length > 100) return
  const targets = selectedRecords.value
  applying.value = true
  let saved = 0; const failures = []
  for (const record of targets) {
    try { await props.save({ ...record, [bulkField.value]: bulkValue.value }); saved++ }
    catch (error) { failures.push(record.name + ': ' + error.message) }
  }
  applying.value = false; selected.value = []; bulkValue.value = ''
  emit('notify', saved + ' records updated.' + (failures.length ? ' ' + failures.length + ' could not be changed. ' + failures[0] : ''), failures.length ? 'error' : 'success')
}
/** Export the visible selection without adding access to any other record. */
function exportSelection() {
  if (!props.canExport || !selectedRecords.value.length) return
  const url = URL.createObjectURL(new Blob([directoryCsv(selectedRecords.value, index.value)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a'); link.href = url; link.download = 'vansor-selected-records.csv'; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
watch([() => props.kind, pageSize], () => { page.value = 1; selected.value = [] })
watch(rows, value => { const allowed = new Set(value.map(record => record.id)); selected.value = selected.value.filter(id => allowed.has(id)) })
watch(bulkField, () => { bulkValue.value = '' })
watch(canSelect, allowed => { if (!allowed) { selectionMode.value = false; selected.value = [] } })
</script>

<template>
  <section class="page-section directory-page">
    <header class="page-heading">
      <div><h1>{{ directoryTitle }}</h1><p>Find a contact, open their details, and agree the next step.</p></div>
      <div class="button-row wrap">
        <NcButton v-if="canEdit" variant="tertiary" @click="emit('import')"><template #icon><Icon name="upload" :size="17" /></template>Import CSV</NcButton>
        <NcActions v-if="canEdit && kind === 'all'" force-menu force-name variant="primary" menu-name="Add stakeholder" aria-label="Add stakeholder">
          <template #icon><Icon name="plus" :size="17" /></template>
          <NcActionButton close-after-click @click="emit('create', 'person')">Add person</NcActionButton>
          <NcActionButton close-after-click @click="emit('create', 'organization')">Add organisation</NcActionButton>
        </NcActions>
        <NcButton v-else-if="canEdit" variant="primary" @click="emit('create', kind)"><template #icon><Icon name="plus" :size="17" /></template>{{ kind === 'person' ? 'Add person' : 'Add organisation' }}</NcButton>
      </div>
    </header>

    <div class="directory-primary-controls">
      <label v-if="kind === 'all'">Show<select :value="filters.addressBookKind || ''" @change="setFilter('addressBookKind', $event.target.value)"><option value="">Organisations & people</option><option value="organization">Organisations</option><option value="person">People</option></select></label>
      <label>Relationship<select :value="filters.role || ''" @change="setFilter('role', $event.target.value)"><option value="">All relationships</option><option v-for="role in roles" :key="role">{{ role }}</option></select></label>
      <label v-if="tags.length || filters.tag">Tag<select :value="filters.tag || ''" @change="setFilter('tag', $event.target.value)"><option value="">All tags</option><option v-for="tag in tags" :key="tag">{{ tag }}</option></select></label>
      <NcButton variant="tertiary" :aria-expanded="advanced" aria-controls="directory-advanced-filters" @click="advanced = !advanced"><template #icon><Icon name="filter" :size="17" /></template>{{ advanced ? 'Fewer filters' : 'More filters' }}{{ advancedCount ? ` (${advancedCount})` : '' }}</NcButton>
      <NcButton v-if="hasFilters" variant="tertiary" @click="clearFilters">Clear filters</NcButton>
    </div>
    <div v-if="advanced" id="directory-advanced-filters" class="directory-advanced-filters">
      <div class="directory-filter-grid">
        <label>Importance<select :value="filters.priority || ''" @change="setFilter('priority', $event.target.value)"><option value="">All importance</option><option v-for="priority in ['critical','high','normal','low']" :key="priority" :value="priority">{{ titleCase(priority) }}</option></select></label>
        <label>Owner<select :value="filters.ownerId || ''" @change="setFilter('ownerId', $event.target.value)"><option value="">Everyone</option><option v-for="member in members" :key="member.userId" :value="member.userId">{{ member.displayName }}</option></select></label>
        <label>Needs attention<select :value="filters.quality || ''" @change="setFilter('quality', $event.target.value)"><option value="">All records</option><option value="unlocated">Missing location</option><option value="located">With coordinates</option><option value="stale">Needs reconnection</option><option value="no-followup">No open follow-up</option><option value="has-followup">Has open follow-up</option><option value="unverified">Not verified</option><option value="archived">Archived</option></select></label>
        <label>Country<select :value="filters.country || ''" @change="setFilter('country', $event.target.value)"><option value="">All countries</option><option v-for="country in countries" :key="country">{{ country }}</option></select></label>
        <label v-if="kind !== 'person'">Industry<select :value="filters.industry || ''" @change="setFilter('industry', $event.target.value)"><option value="">All industries</option><option v-for="industry in industries" :key="industry">{{ industry }}</option></select></label>
        <label>Status<select :value="filters.status || ''" @change="setFilter('status', $event.target.value)"><option value="">All statuses</option><option v-for="status in ['active','prospect','on-hold','inactive','archived']" :key="status" :value="status">{{ titleCase(status) }}</option></select></label>
      </div>
    </div>

    <div v-if="inheritedMapFilter" class="directory-map-filter"><span><Icon name="filter" :size="16" />{{ mapFilterLabel }}</span><NcButton variant="tertiary" size="small" @click="clearMapFilters">Clear map filters</NcButton></div>

    <div class="table-toolbar directory-results-toolbar">
      <p class="muted" role="status">{{ rows.length }} {{ rows.length === 1 ? 'stakeholder' : 'stakeholders' }}<template v-if="hasFilters"> matching your filters</template></p>
      <div class="button-row wrap"><NcButton v-if="canSelect" variant="tertiary" size="small" :pressed="selectionMode" :disabled="applying" @click="toggleSelection">{{ selectionMode ? 'Finish selecting' : 'Select records' }}</NcButton></div>
    </div>
    <details class="directory-display-options">
      <summary>Display options</summary>
      <div class="directory-display-settings">
        <label>Sort<select v-model="sort" aria-label="Sort directory"><option value="name">Name A–Z</option><option value="updated">Recently updated</option><option value="importance">Highest importance</option><option value="followup">Next follow-up</option><option value="contact">Oldest contact first</option></select></label>
        <label>Rows per page<select v-model.number="pageSize" aria-label="Rows per page"><option :value="25">25</option><option :value="50">50</option><option :value="100">100</option></select></label>
        <fieldset class="directory-columns"><legend>Optional columns</legend><div><label v-for="(label, key) in columnOptions" :key="key"><input v-model="columns" type="checkbox" :value="key" />{{ label }}</label></div></fieldset>
      </div>
      <p class="muted">Open a stakeholder for all details. Extra columns can be scrolled within the table.</p>
    </details>

    <div v-if="selectionMode && selected.length" class="directory-bulk" aria-live="polite">
      <strong>{{ selected.length }} selected</strong>
      <NcButton v-if="canExport" variant="secondary" size="small" @click="exportSelection">Export selected</NcButton>
      <template v-if="canEdit && save">
        <select v-model="bulkField" aria-label="Field to update" :disabled="applying"><option value="priority">Importance</option><option value="ownerId">Owner</option><option value="status">Status</option></select>
        <select v-model="bulkValue" aria-label="New value" :disabled="applying"><option value="">Choose value…</option><template v-if="bulkField === 'ownerId'"><option v-for="member in members" :key="member.userId" :value="member.userId">{{ member.displayName }}</option></template><template v-else><option v-for="value in bulkField === 'priority' ? ['critical','high','normal','low'] : ['active','prospect','on-hold','inactive','archived']" :key="value" :value="value">{{ titleCase(value) }}</option></template></select>
        <NcButton variant="primary" size="small" :disabled="applying || !bulkValue || selected.length > 100" @click="applyBulk">{{ applying ? 'Updating…' : 'Apply to selected' }}</NcButton>
        <span v-if="selected.length > 100" class="muted">Select up to 100 records per update.</span>
      </template>
      <button class="text-button" :disabled="applying" @click="selected = []">Clear selection</button>
    </div>

    <div v-if="visible.length" class="table-shell directory-table-shell" tabindex="0" aria-label="Stakeholder directory">
      <table class="directory-table" :style="tableStyle" :class="{ 'extended-columns': columns.length > 3 }">
        <colgroup><col v-if="selectionMode && canSelect" class="directory-selection-column" /><col class="directory-name-column" /><col v-for="key in columns" :key="key" /></colgroup>
        <thead><tr><th v-if="selectionMode && canSelect" class="select-cell"><input type="checkbox" :checked="allPageSelected" aria-label="Select records on this page" :disabled="applying" @change="togglePage" /></th><th>{{ kind === 'all' ? 'Stakeholder' : kind === 'person' ? 'Person' : 'Organisation' }}</th><th v-for="key in columns" :key="key">{{ columnOptions[key] }}</th></tr></thead>
        <tbody><tr v-for="record in visible" :key="record.id" :class="{ selected: selectedId === record.id }">
          <td v-if="selectionMode && canSelect" class="select-cell"><input v-model="selected" type="checkbox" :value="record.id" :aria-label="'Select ' + record.name" :disabled="applying" /></td>
          <td class="directory-name-cell"><button class="entity-cell" @click="emit('select', record.id)"><StakeholderMarker :record="record" /><span><strong>{{ record.name }}</strong><small>{{ kind === 'all' ? [record.kind === 'person' ? 'Person' : 'Organisation', record.kind === 'person' ? record.data.jobTitle : record.data.industry].filter(Boolean).join(' · ') : record.kind === 'person' ? record.data.jobTitle || 'Person' : record.data.industry || 'Organisation' }}</small><small v-if="record.data.doNotContact" class="danger-text">Do not contact</small></span></button></td>
          <td v-for="key in columns" :key="key" :data-label="columnOptions[key]">
            <div v-if="key === 'contactDetails'" class="directory-contact-details"><template v-if="record.data.email"><a v-if="!record.data.doNotContact" :href="'mailto:' + encodeURIComponent(record.data.email)">{{ record.data.email }}</a><span v-else>{{ record.data.email }}</span></template><template v-if="record.data.phone"><a v-if="!record.data.doNotContact" :href="'tel:' + encodeURIComponent(record.data.phone)">{{ record.data.phone }}</a><span v-else>{{ record.data.phone }}</span></template><span v-if="!record.data.email && !record.data.phone" class="muted">No contact details</span></div>
            <div v-else-if="key === 'relationship'" class="role-stack"><span v-for="role in record.roles?.slice(0,2)" :key="role" class="role-tag" :style="{ '--role-color': roleColor(role) }">{{ role }}</span><span v-if="record.roles?.length > 2" class="muted" :title="record.roles.join(', ')">+{{ record.roles.length - 2 }}</span></div>
            <span v-else-if="key === 'location'" class="location-cell"><Icon :name="record.kind === 'person' ? 'building' : 'pin'" :size="14" /><span>{{ locationLabel(record) }}</span><small v-if="locations(record.id).length > 1">+{{ locations(record.id).length - 1 }}</small></span>
            <span v-else-if="key === 'importance'" class="priority-label" :class="record.priority"><i></i>{{ titleCase(record.priority) }}</span>
            <span v-else-if="key === 'owner'">{{ record.ownerName || 'Unassigned' }}</span>
            <template v-else-if="key === 'followup'"><button v-if="index.nextTask.has(record.id)" class="directory-next-step text-button" @click="emit('select', index.nextTask.get(record.id).id)"><span>{{ index.nextTask.get(record.id).name }}</span><small>{{ dateLabel(index.nextTask.get(record.id).data.dueAt) }}</small></button><span v-else class="muted">No scheduled task</span></template>
            <span v-else-if="key === 'contact'" class="muted">{{ index.contact.has(record.id) ? dateLabel(index.contact.get(record.id)) : 'No contact logged' }}</span>
            <template v-else-if="key === 'email'"><a v-if="record.data.email && !record.data.doNotContact" :href="'mailto:' + encodeURIComponent(record.data.email)">{{ record.data.email }}</a><span v-else class="muted">{{ record.data.email || 'Not set' }}</span></template>
            <template v-else-if="key === 'phone'"><a v-if="record.data.phone && !record.data.doNotContact" :href="'tel:' + encodeURIComponent(record.data.phone)">{{ record.data.phone }}</a><span v-else class="muted">{{ record.data.phone || 'Not set' }}</span></template>
            <span v-else-if="key === 'tags'">{{ record.tags?.join(', ') || '—' }}</span>
            <span v-else-if="key === 'status'">{{ titleCase(record.status) }}</span>
          </td>
        </tr></tbody>
      </table>
    </div>
    <div v-else class="empty-state"><Icon :name="kind === 'person' ? 'users' : 'building'" :size="38" /><h3>{{ hasFilters ? 'No stakeholders match these filters' : 'Your address book starts here' }}</h3><p>{{ hasFilters ? 'Clear a filter to widen the results.' : canEdit ? 'Add a person or organisation, or import your contacts from a spreadsheet.' : 'Your accessible people and organisations will appear here when an editor adds them.' }}</p><NcButton v-if="hasFilters" variant="secondary" @click="clearFilters">Clear filters</NcButton></div>
    <footer v-if="rows.length" class="table-pagination"><span>{{ (currentPage - 1) * pageSize + 1 }}–{{ Math.min(currentPage * pageSize, rows.length) }} of {{ rows.length }}</span><div><NcButton variant="secondary" size="small" :disabled="currentPage <= 1" @click="page = currentPage - 1">Previous</NcButton><span>{{ currentPage }} / {{ pageCount }}</span><NcButton variant="secondary" size="small" :disabled="currentPage >= pageCount" @click="page = currentPage + 1">Next</NcButton></div></footer>
  </section>
</template>
