<script setup>
import { computed } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { DATE_STATUS_LABELS, deadlineSummary, fundingAmount, fundingDeadlines, locationMeaning, locationSummary } from '../../lib/funding/model.js'
import { dateLabel, safeUrl, titleCase } from '../../lib/model.js'
const props = defineProps({ record: Object, canEdit: Boolean, expanded: Boolean })
const emit = defineEmits(['assess', 'create'])
const phases = computed(() => fundingDeadlines(props.record))
</script>
<template>
  <section class="funding-record-details">
    <div class="funding-detail-value"><span>{{ record.data.fundingType === 'natural-benefit' ? 'In-kind support' : titleCase(record.data.fundingType || 'Funding route') }} · {{ titleCase(record.data.level || 'call') }}</span><strong>{{ fundingAmount(record) }}</strong><small>{{ record.data.amountBasisText || 'Check the amount basis and conditions before planning an application.' }}</small></div>
    <p class="funding-summary-date"><Icon name="clock" :size="18" /><span><strong>Next date</strong> {{ deadlineSummary(record) }}</span></p>
    <div v-if="canEdit" class="button-row wrap"><NcButton size="small" variant="primary" @click="emit('assess', record)">Assess priority</NcButton><NcButton size="small" variant="secondary" @click="emit('create', 'task', record)">Plan follow-up</NcButton><NcButton size="small" variant="secondary" @click="emit('create', 'document', record)">Add document</NcButton></div>
    <details :key="record.id" :open="expanded" class="funding-context-details">
      <summary>Eligibility, dates & sources</summary>
    <div class="drawer-section"><h3>Location & eligibility</h3><p><Icon name="pin" :size="16" /> {{ locationSummary(record) }}</p><small>{{ locationMeaning(record) }} · {{ titleCase(record.data.precision || 'unknown') }} precision</small><p v-if="record.data.eligibilityArea" class="preserve-lines">{{ record.data.eligibilityArea }}</p><span class="status-pill" :class="{ warning: record.data.eligibilityStatus !== 'eligible' }">{{ titleCase(record.data.eligibilityStatus || 'unassessed') }}</span><p v-if="record.data.eligibilityNotes" class="preserve-lines">{{ record.data.eligibilityNotes }}</p><p v-if="record.data.locationNotes" class="field-hint">{{ record.data.locationNotes }}</p><a v-if="safeUrl(record.data.locationSourceUrl)" :href="safeUrl(record.data.locationSourceUrl)" target="_blank" rel="noopener noreferrer">Location source</a></div>
    <div class="drawer-section"><h3>Application timing</h3><p>{{ deadlineSummary(record) }}</p><p v-if="record.data.deadlineText" class="preserve-lines">{{ record.data.deadlineText }}</p>
      <article v-for="phase in phases" :key="phase.id" class="funding-phase-display"><div class="section-line"><strong>{{ phase.name }}</strong><Icon v-if="phase.done" name="check" :size="16" /></div><p>{{ phase.dueAt ? dateLabel(phase.dueAt) : 'Date to confirm' }}<span v-if="phase.time"> · {{ phase.time }} {{ phase.timezone }}</span></p><small>{{ DATE_STATUS_LABELS[phase.dateStatus] || phase.dateStatus }}</small><p v-if="phase.dateText" class="preserve-lines">{{ phase.dateText }}</p><p v-if="phase.condition" class="preserve-lines">{{ phase.condition }}</p><a v-if="safeUrl(phase.sourceUrl)" :href="safeUrl(phase.sourceUrl)" target="_blank" rel="noopener noreferrer">Phase source</a></article>
      <p class="field-hint">Confirmed phases can synchronise to your chosen Calendar. Use Connections to see Calendar status and create or link a Deck card.</p>
    </div>
    <div class="drawer-section"><h3>Source & register</h3><a v-if="safeUrl(record.data.sourceUrl)" :href="safeUrl(record.data.sourceUrl)" target="_blank" rel="noopener noreferrer">Open official programme page</a><p v-if="record.data.sourceReference">Register reference: {{ record.data.sourceReference }}</p><p v-if="record.data.sourceFile" class="field-hint">{{ record.data.sourceFile }} · {{ record.data.sourceSheet }} · row {{ record.data.sourceRow }}</p><p v-if="record.data.sourceCheckedAt" class="field-hint">Register source check: {{ dateLabel(record.data.sourceCheckedAt) }}</p><p v-if="record.data.sourceRelevance || record.data.sourceAccess">Imported estimates: relevance {{ record.data.sourceRelevance ?? 'unknown' }}/5 · access {{ record.data.sourceAccess ?? 'unknown' }}/5.</p><p v-if="record.data.sourceUncertainty">{{ record.data.sourceUncertainty }}</p><p v-if="record.data.sourceNotes" class="field-hint preserve-lines">{{ record.data.sourceNotes }}</p>
      <details v-if="record.data.sourceDetails" class="funding-original"><summary>All original spreadsheet details</summary><p class="preserve-lines">{{ record.data.sourceDetails }}</p></details>
    </div>
    </details>
  </section>
</template>
<style scoped>
.funding-summary-date{display:flex;align-items:flex-start;gap:8px;margin:0 0 14px;font-size:14px;line-height:1.55}.funding-summary-date>svg{flex-shrink:0;margin-top:2px}.funding-summary-date strong{margin-inline-end:6px}.funding-context-details{margin-top:16px;border:1px solid var(--color-border);border-radius:var(--border-radius-large);padding:12px}.funding-context-details>summary{cursor:pointer;font-size:14px;font-weight:600;line-height:1.5}.funding-context-details[open]>summary{margin-bottom:12px}
.funding-detail-value{display:flex;flex-direction:column;gap:6px;padding:14px;background:var(--color-primary-element-light);border-radius:var(--border-radius-large);margin-bottom:14px}.funding-detail-value>span{font-size:13px;color:var(--color-text-maxcontrast)}.funding-detail-value>strong{font-size:20px;line-height:1.4}.funding-phase-display{padding:12px 0;border-bottom:1px solid var(--color-border);font-size:14px}.funding-phase-display>p{margin-top:5px}.funding-phase-display>a{display:inline-block;margin-top:5px}.funding-original{margin-top:12px;padding:10px;border:1px solid var(--color-border);border-radius:var(--border-radius-large)}.funding-original summary{cursor:pointer;font-weight:600}.funding-original p{font-size:13px;margin-top:12px}.funding-record-details .drawer-section>p{margin-top:7px}.funding-record-details .field-hint{margin-top:8px;font-size:13px}
</style>
