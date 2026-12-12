<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import Icon from '../Icon.vue'
import FundingOverview from './FundingOverview.vue'
import FundingReminderSettings from './FundingReminderSettings.vue'
import FundingOpportunities from './FundingOpportunities.vue'
import FundingGantt from './FundingGantt.vue'
import FundingApplicationsView from './FundingApplicationsView.vue'
import PrioritiesView from './PrioritiesView.vue'
import { DATE_TODAY, titleCase } from '../../lib/model.js'
import { deadlineRange, deadlineYears } from '../../lib/map/deadlines.js'
import { DATE_STATUS_LABELS, fundingDeadlines } from '../../lib/funding/model.js'
import { FUNDING_QUICK_VIEWS, activeFundingQuickView, filterFundingView, fundingFilterChips, fundingFilters, fundingSortDate } from '../../lib/funding/quick-views.js'

const props = defineProps({
  view: String, records: Array, allRecords: Array, selectedId: String, canEdit: Boolean,
  canManage: Boolean, reminders: Object, save: Function, busy: Boolean, weights: Object, search: String, initialFilters: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['navigate', 'select', 'open-page', 'create', 'edit', 'assess', 'import', 'weights', 'rubric', 'reminders', 'notify'])
const filters = ref(fundingFilters(props.initialFilters))
const sort = ref('deadline')
const advanced = ref(false)
const timing = computed(() => ['year', 'range'].includes(filters.value.deadlineMode) ? filters.value.deadlineMode : filters.value.horizon || '')
const period = computed(() => deadlineRange(filters.value))
const years = computed(() => [...new Set([...deadlineYears(allFunding.value), filters.value.deadlineYear].filter(Boolean))].sort())
const tabs = [{ id: 'funding-overview', label: 'Overview', icon: 'grid' }, { id: 'funding-opportunities', label: 'Opportunities', icon: 'globe' }, { id: 'funding-applications', label: 'Applications', icon: 'folder' }, { id: 'funding-gantt', label: 'Gantt', icon: 'chart' }, { id: 'funding-priorities', label: 'Priorities', icon: 'target' }]
const allFunding = computed(() => props.allRecords.filter(record => record.kind === 'funding' && !['archived', 'cancelled'].includes(record.status) && !record.deletedAt))
const matching = computed(() => filterFundingView(props.records, filters.value).sort((a, b) => {
  if (sort.value === 'name') return a.name.localeCompare(b.name)
  if (sort.value === 'reference') return (a.data.sourceReference || a.name).localeCompare(b.data.sourceReference || b.name, undefined, { numeric: true })
  return fundingSortDate(a, filters.value).localeCompare(fundingSortDate(b, filters.value)) || a.name.localeCompare(b.name)
}))
const countries = computed(() => [...new Set(allFunding.value.map(record => record.data.country).filter(Boolean))].sort())
const scopes = computed(() => [...new Set(allFunding.value.map(record => record.data.fundingCountry).filter(Boolean))].sort())
const types = computed(() => [...new Set(allFunding.value.map(record => record.data.fundingType).filter(Boolean))].sort())
const phases = computed(() => matching.value.flatMap(fundingDeadlines).filter(phase => !phase.done || (['year','range'].includes(filters.value.deadlineMode) && filters.value.deadlineIncludeCompleted)))
const mapCountryCount = computed(() => new Set(matching.value.map(record => record.data.country).filter(Boolean)).size)
const activeQuickView = computed(() => activeFundingQuickView(filters.value))
const advancedCount = computed(() => ['scope', 'type', 'certainty', 'stage', 'eligibility'].filter(key => filters.value[key]).length)
const ownerLabel = computed(() => allFunding.value.find(record => record.ownerId === filters.value.ownerId)?.ownerName || '')
const chips = computed(() => fundingFilterChips(filters.value, ownerLabel.value))

/** Applying a quick view starts a clear, visible filter set without hidden rules. */
function applyQuickView(quickView) { filters.value = fundingFilters({ quickView }) }
function reset() { filters.value = fundingFilters(); sort.value = 'deadline' }
/** One timing control avoids combining a rolling horizon with a hidden year range. */
function chooseTiming(value) {
  const ranged = ['year', 'range'].includes(value)
  filters.value = { ...filters.value, horizon: ranged ? '' : value, deadlineMode: ranged ? value : '',
    deadlineYear: filters.value.deadlineYear || String(Number(DATE_TODAY().slice(0, 4)) + 1),
    deadlineIncludeCompleted: ranged ? filters.value.deadlineIncludeCompleted : false }
}
function removeFilter(key) { filters.value = { ...filters.value, [key]: '', ...(key === 'deadlineMode' ? { deadlineYear: '', deadlineFrom: '', deadlineTo: '', deadlineIncludeCompleted: false } : {}) } }

// Only a new drill-down payload resets filters; ordinary view switching preserves them.
watch(() => props.initialFilters, value => { filters.value = fundingFilters(value) })
</script>

<template>
  <section class="funding-workspace" :class="{ 'priority-workspace': view === 'funding-priorities' }">
    <div class="funding-view-tabs">
      <nav aria-label="Funding views"><NcButton v-for="tab in tabs" :key="tab.id" :pressed="view === tab.id" :variant="view === tab.id ? 'primary' : 'tertiary'" @click="emit('navigate', tab.id)"><template #icon><Icon :name="tab.icon" /></template>{{ tab.label }}</NcButton></nav>
    </div>
    <header v-if="!['funding-priorities', 'funding-applications', 'funding-overview'].includes(view)" class="funding-page-heading">
      <div><h2>{{ view === 'funding-gantt' ? 'Plan around the deadlines' : 'Funding opportunities' }}</h2><p>{{ view === 'funding-gantt' ? 'Compare application dates and the work needed to prepare.' : 'Compare funding routes, check the requirements and decide what to prepare.' }}</p></div>
      <div class="button-row">
        <NcButton v-if="canEdit" variant="primary" @click="emit('create', 'funding')"><template #icon><Icon name="plus" :size="18" /></template>Add funding</NcButton>
        <NcActions v-if="canEdit" force-menu aria-label="More funding actions" variant="tertiary"><NcActionButton close-after-click @click="emit('import')">Import CSV</NcActionButton></NcActions>
      </div>
    </header>
    <template v-if="!['funding-priorities', 'funding-applications', 'funding-overview'].includes(view)">
      <form class="funding-control-panel" aria-label="Filter funding opportunities" @submit.prevent>
        <div class="funding-primary-filters">
          <label><span>Country</span><select v-model="filters.country"><option value="">All places</option><option v-for="country in countries" :key="country">{{ country }}</option></select></label>
          <label><span>When</span><select :value="timing" @change="chooseTiming($event.target.value)"><option value="">All dates</option><option value="30">Next 30 days</option><option value="90">Next 90 days</option><option value="365">Next 12 months</option><option value="year">A specific year</option><option value="range">Custom date range</option><option value="undated">No exact date</option></select></label>
          <label v-if="timing === 'year'"><span>Year</span><select v-model="filters.deadlineYear"><option v-for="year in years" :key="year" :value="year">{{ year }}</option></select></label>
          <label v-if="timing === 'range'"><span>From</span><input v-model="filters.deadlineFrom" type="date" /></label>
          <label v-if="timing === 'range'"><span>Through</span><input v-model="filters.deadlineTo" type="date" /></label>
          <NcButton variant="tertiary" size="small" :aria-expanded="advanced" aria-controls="funding-advanced-filters" @click="advanced = !advanced"><template #icon><Icon name="filter" :size="18" /></template>{{ advanced ? 'Fewer options' : 'More filters' }}{{ advancedCount ? ` (${advancedCount})` : '' }}</NcButton>
        </div>
        <p v-if="period.error" class="danger-text" role="alert">{{ period.error }}</p>
        <div v-if="advanced" id="funding-advanced-filters" class="funding-advanced-filters">
          <label><span>Quick view</span><select :value="activeQuickView" @change="applyQuickView($event.target.value)"><option v-if="!activeQuickView" value="" disabled>Custom filters</option><option v-for="item in FUNDING_QUICK_VIEWS" :key="item.id" :value="item.id">{{ item.label }}</option></select></label>
          <label v-if="view === 'funding-opportunities'"><span>Sort results</span><select v-model="sort"><option value="deadline">Next date first</option><option value="name">Name</option><option value="reference">Register ID</option></select></label>
          <label v-if="period.active" class="funding-completed-toggle"><input v-model="filters.deadlineIncludeCompleted" type="checkbox" />Include completed work</label>
          <label v-if="scopes.length"><span>Programme scope</span><select v-model="filters.scope"><option value="">All scopes</option><option v-for="scope in scopes" :key="scope">{{ scope }}</option></select></label>
          <label><span>Instrument</span><select v-model="filters.type"><option value="">All funding types</option><option v-for="type in types" :key="type" :value="type">{{ type === 'natural-benefit' ? 'In-kind support' : titleCase(type) }}</option></select></label>
          <label><span>Date certainty</span><select v-model="filters.certainty"><option value="">All statuses</option><option v-for="(label, status) in DATE_STATUS_LABELS" :key="status" :value="status">{{ label }}</option></select></label>
          <label><span>Application stage</span><select v-model="filters.stage"><option value="">All stages</option><option value="researching">Researching</option><option value="eligible">Eligible</option><option value="preparing">Preparing</option><option value="submitted">Submitted</option><option value="awarded">Awarded</option><option value="rejected">Rejected</option><option value="withdrawn">Withdrawn</option><option value="closed">Closed</option></select></label>
          <label><span>Eligibility</span><select v-model="filters.eligibility"><option value="">All eligibility</option><option value="check">Eligibility to check</option><option value="unassessed">Not assessed</option><option value="needs-check">Needs checking</option><option value="eligible">Eligible</option><option value="ineligible">Not eligible</option></select></label>
        </div>
        <div v-if="chips.length" class="funding-active-filters" aria-label="Active funding filters">
          <NcButton v-for="chip in chips" :key="chip.key" class="funding-filter-chip" variant="tertiary" size="small" :aria-label="`Remove filter: ${chip.label}`" @click="removeFilter(chip.key)"><template #icon><Icon name="close" :size="16" /></template>{{ chip.label }}</NcButton>
          <NcButton variant="tertiary" size="small" @click="reset">Clear filters</NcButton>
        </div>
      </form>
      <div class="funding-result-summary" role="status" aria-live="polite">
        <div><strong>{{ matching.length }}</strong> funding {{ matching.length === 1 ? 'route' : 'routes' }}<span v-if="search"> matching “{{ search }}”</span><span class="funding-summary-separator">·</span><span>{{ mapCountryCount }} {{ mapCountryCount === 1 ? 'country or area' : 'countries or areas' }}</span></div>
        <span>{{ phases.filter(phase => phase.dateStatus === 'confirmed' && phase.dueAt).length }} confirmed dates<span class="funding-summary-separator">·</span>{{ phases.filter(phase => phase.dateStatus !== 'confirmed' && phase.dueAt).length }} estimates</span>
        <p v-if="period.active && !period.error" class="funding-phase-hint">Matching application dates: {{ period.label }}. Other phases remain in each record.</p>
      </div>
    </template>

    <FundingOverview v-if="view === 'funding-overview'" :records="records" :can-edit="canEdit" :search="search" @navigate="emit('navigate', $event)" @select="emit('select', $event)" @create="emit('create', $event)" @import="emit('import')" />
    <FundingOpportunities v-else-if="view === 'funding-opportunities'" :records="matching" :selected-id="selectedId" :can-edit="canEdit" @select="emit('select', $event)" @open-page="emit('open-page', $event)" @assess="emit('assess', $event)" @create="emit('create', $event)" />
    <FundingGantt v-else-if="view === 'funding-gantt'" :records="matching" :all-records="allRecords" :can-edit="canEdit" @select="emit('select', $event)" @edit="record => emit('edit', record, 'dates')" />
    <FundingApplicationsView v-else-if="view === 'funding-applications'" :records="records" :all-records="allRecords" :can-edit="canEdit" :busy="busy" :save="save" :search="search" @select="emit('select', $event)" @open-page="emit('open-page', $event)" @create="(kind, related) => emit('create', kind, related)" @import="emit('import')" @notify="emit('notify', $event)" />
    <PrioritiesView v-else :records="records" :all-records="allRecords" :weights="weights" :can-edit="canEdit" :can-manage="canManage" :search="search" @select="emit('select', $event)" @assess="emit('assess', $event)" @create="(kind, related, options) => emit('create', kind, related, options)" @weights="emit('weights', $event)" @rubric="emit('rubric', $event)" @notify="emit('notify', $event)" />
    <div class="funding-section-settings"><FundingReminderSettings :settings="reminders" :can-manage="canManage" @saved="emit('reminders', $event)" @notify="emit('notify', $event)" /></div>
  </section>
</template>
