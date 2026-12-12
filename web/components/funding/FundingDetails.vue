<script setup>
import { computed } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import FundingFinancialSummary from './FundingFinancialSummary.vue'
import { summariseFundingApplications } from '../../lib/funding/applications.js'
import { applicationMoney } from '../../lib/funding/application-ui.js'
import { taskScheduleLabel } from '../../lib/task-display.js'
import { fundingApplicationDates } from '../../../shared/funding-applications.js'
import Icon from '../Icon.vue'
import { DATE_STATUS_LABELS, deadlineSummary, nextFundingDeadline, fundingAmount, fundingDeadlines, locationMeaning, locationSummary } from '../../lib/funding/model.js'
import { DATE_TODAY, dateLabel, safeUrl, titleCase } from '../../lib/model.js'
const props = defineProps({ record: Object, canEdit: Boolean, expanded: Boolean })
const emit = defineEmits(['assess', 'create', 'edit-dates'])
const phases = computed(() => fundingDeadlines(props.record))
const next = computed(() => nextFundingDeadline(props.record))
const past = computed(() => next.value?.dueAt < DATE_TODAY())
const summary = computed(() => summariseFundingApplications([props.record]))
const amountNote = computed(() => {
  const { amountBasisText, amountText } = props.record.data
  return amountBasisText || (amountText !== fundingAmount(props.record) ? amountText : '')
})
const scheduled = computed(() => new Map([
  ...(props.record.data.scheduledDates || []).map(date => ['scheduled:' + date.id, date.dueAt]),
  ...fundingApplicationDates(props.record).map(date => [date.id, date.dueAt]),
]))

/** Preserve the source clock for call cutoffs and localise timed workspace milestones. */
function phaseLabel(phase) {
  const original = scheduled.value.get(phase.id)
  if (original) return taskScheduleLabel(original)
  const date = phase.dueAt ? dateLabel(phase.dueAt) : 'Date to confirm'
  return phase.time ? [date, phase.time, phase.timezone].filter(Boolean).join(' · ') : date
}

/** Internal work and estimated decisions must not acquire a confirmed source label. */
function phaseStatus(phase) {
  if (phase.id?.startsWith('scheduled:')) return 'Workspace milestone'
  if (phase.applicationId) return phase.dateStatus === 'planned' ? 'Estimated application date' : 'Application milestone'
  return DATE_STATUS_LABELS[phase.dateStatus] || 'Date not known'
}
</script>
<template>
  <section class="funding-record-details">
    <div class="funding-key-facts" :class="{ expanded }">
      <div class="funding-detail-value">
        <span>Available funding · {{ titleCase(record.data.fundingType || record.data.level || 'Funding route') }}</span>
        <strong>{{ fundingAmount(record) }}</strong>
        <small v-if="amountNote">{{ amountNote }}</small>
        <small v-if="Number.isFinite(record.data.amountProjectBudget)">Total project budget {{ applicationMoney(record.data.amountProjectBudget, record.data.currency) }}</small>
        <small v-if="Number.isFinite(record.data.fundingRate)">Funding rate {{ record.data.fundingRate }}%</small>
        <small v-if="Number.isFinite(record.data.ownContribution)">Own contribution {{ applicationMoney(record.data.ownContribution, record.data.currency) }}</small>
      </div>
      <div class="funding-detail-value funding-cutoff" :class="{ past }">
        <span>{{ past ? 'Past date' : 'Next date' }}<template v-if="next"> · {{ next.name }}</template></span>
        <strong>{{ next ? phaseLabel(next) : deadlineSummary(record) }}</strong>
        <small v-if="next">{{ phaseStatus(next) }}</small>
        <button v-if="canEdit" class="text-button" @click="emit('edit-dates')">Edit dates and times</button>
      </div>
    </div>
    <FundingFinancialSummary v-if="expanded && summary.rows.length" :summary="summary" compact />
    <div v-if="canEdit" class="button-row wrap"><NcButton size="small" variant="primary" @click="emit('assess', record)">Assess priority</NcButton><NcButton size="small" variant="secondary" @click="emit('create', 'task', record)">Plan follow-up</NcButton><NcButton size="small" variant="secondary" @click="emit('create', 'document', record)">Add document</NcButton></div>
    <details :key="record.id" :open="expanded" class="funding-context-details">
      <summary>Eligibility, dates & sources</summary>
    <div class="drawer-section"><h3>Location & eligibility</h3><p><Icon name="pin" :size="16" /> {{ locationSummary(record) }}</p><small>{{ locationMeaning(record) }} · {{ titleCase(record.data.precision || 'unknown') }} precision</small><p v-if="record.data.eligibilityArea" class="preserve-lines">{{ record.data.eligibilityArea }}</p><span class="status-pill" :class="{ warning: record.data.eligibilityStatus !== 'eligible' }">{{ titleCase(record.data.eligibilityStatus || 'unassessed') }}</span><p v-if="record.data.eligibilityNotes" class="preserve-lines">{{ record.data.eligibilityNotes }}</p><p v-if="record.data.locationNotes" class="field-hint">{{ record.data.locationNotes }}</p><a v-if="safeUrl(record.data.locationSourceUrl)" :href="safeUrl(record.data.locationSourceUrl)" target="_blank" rel="noopener noreferrer">Location source</a></div>
    <div class="drawer-section"><h3>Application timing</h3><p v-if="record.data.deadlineText" class="preserve-lines">{{ record.data.deadlineText }}</p>
      <article v-for="phase in phases" :key="phase.id" class="funding-phase-display"><div class="section-line"><strong>{{ phase.name }}</strong><Icon v-if="phase.done" name="check" :size="16" /></div><p>{{ phaseLabel(phase) }}</p><small>{{ phaseStatus(phase) }}</small><p v-if="phase.dateText" class="preserve-lines">{{ phase.dateText }}</p><p v-if="phase.condition" class="preserve-lines">{{ phase.condition }}</p><a v-if="safeUrl(phase.sourceUrl)" :href="safeUrl(phase.sourceUrl)" target="_blank" rel="noopener noreferrer">Phase source</a></article>
      <p class="field-hint">Confirmed phases can synchronise to your chosen Calendar. Use Connections to see Calendar status and create or link a Deck card.</p>
    </div>
    <div class="drawer-section"><h3>Source & register</h3><a v-if="safeUrl(record.data.sourceUrl)" :href="safeUrl(record.data.sourceUrl)" target="_blank" rel="noopener noreferrer">Open official programme page</a><p v-if="record.data.sourceReference">Register reference: {{ record.data.sourceReference }}</p><p v-if="record.data.sourceFile" class="field-hint">{{ record.data.sourceFile }} · {{ record.data.sourceSheet }} · row {{ record.data.sourceRow }}</p><p v-if="record.data.sourceCheckedAt" class="field-hint">Register source check: {{ dateLabel(record.data.sourceCheckedAt) }}</p><p v-if="record.data.sourceRelevance || record.data.sourceAccess">Imported estimates: relevance {{ record.data.sourceRelevance ?? 'unknown' }}/5 · access {{ record.data.sourceAccess ?? 'unknown' }}/5.</p><p v-if="record.data.sourceUncertainty">{{ record.data.sourceUncertainty }}</p><p v-if="record.data.sourceNotes" class="field-hint preserve-lines">{{ record.data.sourceNotes }}</p>
      <details v-if="record.data.sourceDetails" class="funding-original"><summary>All original spreadsheet details</summary><p class="preserve-lines">{{ record.data.sourceDetails }}</p></details>
    </div>
    </details>
  </section>
</template>
<style scoped>
.funding-key-facts { display:grid; gap:12px; margin-bottom:14px; }
.funding-key-facts .funding-detail-value { margin:0; min-width:0; overflow-wrap:anywhere; }
.funding-key-facts .funding-cutoff { background:var(--canvas); align-items:start; }
.funding-key-facts .funding-cutoff.past { border-inline-start:4px solid var(--warning); }
.funding-key-facts .funding-cutoff strong { font-size:20px; }
@media (min-width: 980px) { .funding-key-facts.expanded { grid-template-columns:repeat(2,minmax(0,1fr)); } }
.funding-context-details{margin-top:16px;border:1px solid var(--color-border);border-radius:var(--border-radius-large);padding:12px}.funding-context-details>summary{cursor:pointer;font-size:14px;font-weight:600;line-height:1.5}.funding-context-details[open]>summary{margin-bottom:12px}
.funding-detail-value{display:flex;flex-direction:column;gap:6px;padding:14px;background:var(--color-primary-element-light);border-radius:var(--border-radius-large);margin-bottom:14px}.funding-detail-value>span{font-size:13px;color:var(--color-text-maxcontrast)}.funding-detail-value>strong{font-size:20px;line-height:1.4}.funding-phase-display{padding:12px 0;border-bottom:1px solid var(--color-border);font-size:14px}.funding-phase-display>p{margin-top:5px}.funding-phase-display>a{display:inline-block;margin-top:5px}.funding-original{margin-top:12px;padding:10px;border:1px solid var(--color-border);border-radius:var(--border-radius-large)}.funding-original summary{cursor:pointer;font-weight:600}.funding-original p{font-size:13px;margin-top:12px}.funding-record-details .drawer-section>p{margin-top:7px}.funding-record-details .field-hint{margin-top:8px;font-size:13px}
</style>
