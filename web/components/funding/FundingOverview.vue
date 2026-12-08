<script setup>
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import Icon from '../Icon.vue'
import FundingFinancialSummary from './FundingFinancialSummary.vue'
import DocumentsOverview from '../overview/DocumentsOverview.vue'
import { fundingDashboard } from '../../lib/funding/overview.js'
import { dateLabel } from '../../lib/model.js'
import '../../styles/funding-overview.css'

const props = defineProps({ records: { type: Array, default: () => [] }, canEdit: Boolean, search: String })
const emit = defineEmits(['navigate', 'select', 'create', 'import'])
const horizon = ref(90)
const dashboard = computed(() => fundingDashboard(props.records, { horizonDays: horizon.value }))
const stats = computed(() => [
  { label: 'Opportunities', value: dashboard.value.active.length, hint: 'Active funding routes', view: 'funding-opportunities', icon: 'globe' },
  { label: 'In preparation', value: dashboard.value.preparing.length, hint: 'Draft applications or preparation', view: 'funding-applications', icon: 'folder' },
  { label: 'Awaiting an answer', value: dashboard.value.finances.counts.submitted, hint: 'Submitted application rounds', view: 'funding-applications', icon: 'clock' },
  { label: 'Awarded', value: dashboard.value.finances.counts.awarded, hint: 'Confirmed decisions recorded', view: 'funding-applications', icon: 'check' },
])
</script>
<template>
  <section class="funding-overview" aria-label="Funding overview">
    <header class="funding-dashboard-heading"><div><h2>Funding at a glance</h2><p>See what is in preparation, what was awarded and what needs attention next.</p></div><div class="button-row wrap"><NcButton v-if="canEdit" variant="primary" @click="emit('create', 'funding')"><template #icon><Icon name="plus" /></template>Add funding</NcButton><NcActions v-if="canEdit" force-menu aria-label="More funding actions" variant="tertiary"><NcActionButton close-after-click @click="emit('import')">Import CSV</NcActionButton></NcActions></div></header>
    <div class="funding-dashboard-stats" aria-label="Funding progress"><button v-for="stat in stats" :key="stat.label" @click="emit('navigate', stat.view)"><span><Icon :name="stat.icon" :size="18" />{{ stat.label }}</span><strong>{{ stat.value }}</strong><small>{{ stat.hint }}</small></button></div>
    <section class="funding-dashboard-panel" aria-labelledby="funding-finances-heading"><header><div><h3 id="funding-finances-heading">Applied for, awarded and received</h3><p>Application history{{ search ? ` matching “${search}”` : '' }}, including archived opportunities. Currencies stay separate.</p></div><NcButton variant="tertiary" size="small" @click="emit('navigate', 'funding-applications')">Open applications</NcButton></header><FundingFinancialSummary :summary="dashboard.finances" /></section>
    <div class="funding-dashboard-grid">
      <section class="funding-dashboard-panel" aria-labelledby="funding-next-heading"><header><div><h3 id="funding-next-heading">Next deadlines</h3><p>Confirmed application, decision and reporting dates.</p></div><select v-model.number="horizon" aria-label="Funding overview period"><option :value="30">Next 30 days</option><option :value="90">Next 90 days</option><option :value="365">Next year</option></select></header>
        <p v-if="!dashboard.upcoming.length" class="funding-dashboard-empty">No confirmed dates in this period. Open an opportunity to verify its timetable.</p>
        <article v-for="date in dashboard.upcoming.slice(0, 5)" :key="date.key" class="funding-dashboard-date"><span>{{ dateLabel(date.date) }}</span><div><button @click="emit('select', date.record.id)">{{ date.record.name }}</button><small>{{ date.name }}</small></div></article>
        <footer><span>{{ dashboard.upcoming.length }} confirmed · {{ dashboard.estimates.length }} estimated</span><NcButton variant="tertiary" size="small" @click="emit('navigate', 'funding-gantt')">Open timeline</NcButton></footer>
      </section>
      <section class="funding-dashboard-panel" aria-labelledby="funding-attention-heading"><header><div><h3 id="funding-attention-heading">Keep preparation moving</h3><p>Open the record to check its documents and next action.</p></div></header>
        <p v-if="!dashboard.preparing.length" class="funding-dashboard-empty">No applications in preparation yet. Choose an opportunity, check eligibility and start a draft application.</p>
        <button v-for="record in dashboard.preparing.slice(0, 5)" :key="record.id" class="funding-dashboard-record" @click="emit('select', record.id)"><strong>{{ record.name }}</strong><span>{{ record.ownerName || 'Choose a relationship owner' }}</span></button>
        <footer><span>{{ dashboard.overdue.length }} past dates to resolve · {{ dashboard.undated.length }} opportunities without a date</span><NcButton variant="tertiary" size="small" @click="emit('navigate', 'funding-opportunities')">Browse opportunities</NcButton></footer>
      </section>
    </div>
    <DocumentsOverview :records="dashboard.active" @select="emit('select', $event)" />
  </section>
</template>
