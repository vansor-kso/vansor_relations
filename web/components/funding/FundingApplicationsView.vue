<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import RecordPicker from '../forms/RecordPicker.vue'
import FundingApplicationEditor from './FundingApplicationEditor.vue'
import FundingFinancialSummary from './FundingFinancialSummary.vue'
import DocumentReadiness from '../documents/DocumentReadiness.vue'
import { useDocumentSummaries } from '../../composables/useDocumentSummaries.js'
import { APPLICATION_STATUSES, applicationIsSubmitted, applicationReceivedAmount, applicationStatusLabel, fundingApplicationRows, summariseFundingApplications } from '../../lib/funding/applications.js'
import { applicationMoney, filterApplicationRows, nextApplicationDate, openApplicationRound } from '../../lib/funding/application-ui.js'
import { taskScheduleLabel } from '../../lib/task-display.js'
import '../../styles/funding-applications.css'

const props = defineProps({ records: { type: Array, default: () => [] }, allRecords: { type: Array, default: () => [] }, canEdit: Boolean, busy: Boolean, save: Function, search: String })
const emit = defineEmits(['select', 'open-page', 'create', 'import', 'notify'])
const status = ref(''); const currency = ref(''); const year = ref(''); const moreFilters = ref(false)
const page = ref(1); const pageSize = 25
const choosing = ref(false); const chosenId = ref(''); const editor = ref(null); const editorSession = ref(0)
const funding = computed(() => props.records.filter(record => record.kind === 'funding' && !record.deletedAt))
const summary = computed(() => summariseFundingApplications(funding.value))
const rows = computed(() => filterApplicationRows(fundingApplicationRows(funding.value), { status: status.value, currency: currency.value, year: year.value }).sort((a, b) => {
  const aNext = nextApplicationDate(a.application); const bNext = nextApplicationDate(b.application)
  return (aNext?.date || '9999').localeCompare(bNext?.date || '9999') || a.application.name.localeCompare(b.application.name)
}))
const visible = computed(() => rows.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const documentRecords = computed(() => [...new Map(visible.value.map(row => [row.record.id, row.record])).values()])
const { items: documentSummaries, loading: checkingDocuments } = useDocumentSummaries(documentRecords)
const pages = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize)))
const years = computed(() => [...new Set(summary.value.rows.map(row => row.application.submittedAt?.slice(0, 4)).filter(Boolean))].sort().reverse())
const missingApplications = computed(() => funding.value.filter(record => !record.data.applications?.length && !['archived', 'cancelled'].includes(record.status)))
const canWrite = computed(() => props.canEdit && typeof props.save === 'function')
const selectedFunding = computed(() => props.allRecords.find(record => record.id === chosenId.value && record.kind === 'funding' && !record.deletedAt))
const editorRecord = computed(() => editor.value?.record)
watch([status, currency, year, () => props.search], () => { page.value = 1 })
watch(pages, value => { page.value = Math.min(page.value, value) })
/** Editing keeps a fixed parent revision so concurrent changes remain visible conflicts. */
function edit(record, application = null, mode = '') { if (!canWrite.value || props.busy) return; editor.value = { record, application, mode }; editorSession.value++ }
function add() { if (!canWrite.value || props.busy) return; chosenId.value = ''; choosing.value = true }
function start() { if (selectedFunding.value) { edit(selectedFunding.value); choosing.value = false } }
function saved() { editor.value = null; emit('notify', 'Funding application saved.') }
watch(canWrite, allowed => { if (!allowed) { editor.value = null; choosing.value = false; chosenId.value = '' } })
</script>
<template>
  <section class="funding-applications-view" aria-label="Funding application overview">
    <header class="application-page-heading"><div><h2>Applications & funding received</h2><p>Follow each submission through its decision, payments and remaining deadlines.</p></div><div class="button-row wrap"><NcButton v-if="canWrite" variant="primary" @click="add">Track application</NcButton><NcActions v-if="canEdit" force-menu aria-label="More application actions" variant="tertiary"><NcActionButton close-after-click @click="emit('import')">Import CSV</NcActionButton></NcActions></div></header>
    <div class="application-counts" aria-label="Application progress summary"><span><strong>{{ summary.counts.applications }}</strong> applications</span><span><strong>{{ summary.counts.submitted }}</strong> awaiting an answer</span><span><strong>{{ summary.counts.awarded }}</strong> awarded</span><span><strong>{{ summary.counts.notApplied }}</strong> opportunities not applied for</span></div>
    <details class="application-financial-details">
      <summary>Funding totals</summary>
      <FundingFinancialSummary :summary="summary" :currency="currency" />
      <p class="application-totals-scope">Totals cover all application dates in {{ search ? 'the matching opportunities' : 'your accessible funding history' }}, including archived opportunities. Progress and year filters only change the register; the currency choice applies to both.</p>
    </details>
    <details v-if="summary.legacyUntracked?.length" class="application-legacy"><summary>{{ summary.legacyUntracked.length }} recorded stage{{ summary.legacyUntracked.length === 1 ? '' : 's' }} need application details</summary><p>These opportunities already have a submitted or decision stage. Their estimated funding ranges are not treated as application or payment amounts.</p><div class="application-legacy-list"><button v-for="record in summary.legacyUntracked" :key="record.id" class="text-button" @click="emit('select', record.id)">{{ record.name }}</button></div></details>
    <div class="application-list-heading"><h3>Application register</h3><span>{{ rows.length }} matching application{{ rows.length === 1 ? '' : 's' }}</span></div>
    <form class="application-list-filters" aria-label="Filter funding applications" @submit.prevent><label><span>Progress</span><select v-model="status"><option value="">All applications</option><option v-for="item in APPLICATION_STATUSES" :key="item.id" :value="item.id">{{ item.label }}</option></select></label><label v-if="summary.currencies.length > 1 || currency"><span>Currency</span><select v-model="currency"><option value="">All currencies</option><option v-for="group in summary.currencies" :key="group.currency || 'unknown'" :value="group.currency || 'unknown'">{{ group.currency || 'Currency not set' }}</option></select></label><NcButton variant="tertiary" size="small" :aria-expanded="moreFilters" @click="moreFilters = !moreFilters">{{ moreFilters ? 'Fewer filters' : 'More filters' }}</NcButton><label v-if="moreFilters || year"><span>Submitted in</span><select v-model="year"><option value="">All years, including undated</option><option v-for="value in years" :key="value">{{ value }}</option></select></label><NcButton v-if="status || currency || year" variant="tertiary" size="small" @click="status = ''; currency = ''; year = ''">Clear filters</NcButton></form>
    <div v-if="rows.length" class="application-table-wrap"><table class="application-table"><caption class="sr-only">Funding applications, decisions and payments</caption><thead><tr><th>Application</th><th>Progress & next date</th><th>Funding</th><th>Next action</th></tr></thead><tbody><tr v-for="row in visible" :key="`${row.record.id}:${row.application.id}`"><td data-label="Application"><button class="application-record-name" @click="openApplicationRound(emit, row.record.id, row.application.id)">{{ row.application.name }}</button><span>{{ row.record.name }}</span><small v-if="row.application.reference">{{ row.application.reference }}</small><small v-if="row.record.status === 'archived'">Archived opportunity</small></td><td data-label="Progress & next date"><span class="application-status" :class="row.application.status">{{ applicationStatusLabel(row.application) }}</span><small v-if="row.application.submittedAt">Applied {{ taskScheduleLabel(row.application.submittedAt) }}</small><p v-if="nextApplicationDate(row.application)">{{ nextApplicationDate(row.application).text }}</p><small v-else>No remaining date recorded</small><div v-if="row.record.data.documentChecklist?.length" class="application-document-progress"><small>Opportunity documents</small><DocumentReadiness :progress="documentSummaries[row.record.id]?.progress" :status="checkingDocuments ? 'checking' : documentSummaries[row.record.id]?.status || 'unavailable'" compact /></div></td><td data-label="Funding"><dl class="application-row-amounts"><div><dt>{{ applicationIsSubmitted(row.application) ? 'Applied for' : 'Planned request' }}</dt><dd>{{ applicationMoney(row.application.requestedAmount, row.application.currency) }}</dd></div><div v-if="row.application.status === 'awarded'"><dt>Awarded</dt><dd>{{ applicationMoney(row.application.awardedAmount, row.application.currency) }}</dd></div><div><dt>Received</dt><dd>{{ applicationMoney(applicationReceivedAmount(row.application), row.application.currency) }}</dd></div></dl></td><td data-label="Next action"><div v-if="canWrite" class="application-table-actions"><NcButton v-if="row.application.status === 'draft'" variant="secondary" size="small" @click="edit(row.record, row.application, 'submitted')">Mark as applied</NcButton><NcButton v-else-if="row.application.status === 'submitted'" variant="secondary" size="small" @click="edit(row.record, row.application, 'decision')">Record decision</NcButton><NcButton v-else-if="row.application.status === 'awarded'" variant="secondary" size="small" @click="edit(row.record, row.application, 'payment')">Record payment</NcButton><NcButton variant="tertiary" size="small" @click="edit(row.record, row.application)">Edit details</NcButton></div><NcButton variant="tertiary" size="small" :aria-label="`Open application ${row.application.name}`" @click="openApplicationRound(emit, row.record.id, row.application.id)">Open application</NcButton></td></tr></tbody></table></div>
    <div v-else class="application-empty"><h3>{{ summary.counts.applications ? 'No matching applications' : 'Track your first application' }}</h3><p>{{ summary.counts.applications ? 'Change the filters to see other applications.' : 'Choose an existing opportunity, record your submission and keep following it through the decision and payments.' }}</p><NcButton v-if="canWrite" variant="secondary" @click="add">Track application</NcButton></div>
    <div v-if="pages > 1" class="application-pagination"><span>{{ (page - 1) * pageSize + 1 }}–{{ Math.min(page * pageSize, rows.length) }} of {{ rows.length }}</span><NcButton variant="tertiary" size="small" :disabled="page === 1" @click="page--">Previous</NcButton><span>{{ page }} / {{ pages }}</span><NcButton variant="tertiary" size="small" :disabled="page === pages" @click="page++">Next</NcButton></div>
    <details v-if="missingApplications.length" class="application-not-applied"><summary>Opportunities with no application details <span>{{ missingApplications.length }}</span></summary><p>Open an opportunity to review eligibility, available funding, links and documents before applying.</p><div class="application-legacy-list"><button v-for="record in missingApplications.slice(0, 20)" :key="record.id" class="text-button" @click="emit('select', record.id)">{{ record.name }}</button></div><p v-if="missingApplications.length > 20">Showing 20 of {{ missingApplications.length }}. Search above or use Opportunities to find another opportunity.</p></details>
    <NcDialog v-if="choosing" :open="true" name="Choose a funding opportunity" class="vansor-dialog" @update:open="choosing = false"><div class="vansor-ui application-opportunity-choice"><p>Each application belongs to a funding opportunity. Later rounds can use the same opportunity.</p><RecordPicker v-model="chosenId" :records="allRecords" :kinds="['funding']" label="Funding opportunity" /><NcButton v-if="canEdit" variant="tertiary" size="small" @click="choosing = false; emit('create', 'funding')">Add a new funding opportunity</NcButton></div><template #actions><NcButton variant="secondary" @click="choosing = false">Cancel</NcButton><NcButton variant="primary" :disabled="!selectedFunding" @click="start">Continue</NcButton></template></NcDialog>
    <FundingApplicationEditor v-if="editorRecord" :key="editorSession" :record="editorRecord" :application="editor.application" :mode="editor.mode" :busy="busy" :save="save" @close="editor = null" @saved="saved" />
  </section>
</template>
