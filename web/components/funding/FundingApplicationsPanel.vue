<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import FundingApplicationEditor from './FundingApplicationEditor.vue'
import { applicationIsSubmitted, applicationOutstandingAmount, applicationReceivedAmount, applicationStatusLabel, newFundingApplication } from '../../lib/funding/applications.js'
import { applicationAnchor, applicationMoney, nextApplicationDate, openApplicationRound } from '../../lib/funding/application-ui.js'
import { safeUrl } from '../../lib/model.js'
import { taskScheduleLabel } from '../../lib/task-display.js'
import '../../styles/funding-applications.css'
const props = defineProps({ fullPage: Boolean, record: { type: Object, required: true }, records: Array, canEdit: Boolean, busy: Boolean, save: Function })
const emit = defineEmits(['open-page', 'focus-round', 'notify', 'changed', 'saved', 'create', 'select'])
const editing = ref(null); const editingRecord = ref(null); const editorMode = ref(''); const editorSession = ref(0)
const applications = computed(() => props.record.data.applications || [])
const applied = computed(() => applications.value.filter(applicationIsSubmitted).length)
const legacyStage = computed(() => !applications.value.length && ['submitted', 'awarded', 'rejected', 'withdrawn'].includes(props.record.data.stage) ? props.record.data.stage : '')
const canWrite = computed(() => props.canEdit && typeof props.save === 'function')
/** A new round starts as a draft; the user explicitly records submission and any decision. */
function open(application = null, mode = '') {
  if (!canWrite.value || props.busy) return
  editingRecord.value = JSON.parse(JSON.stringify(props.record))
  editing.value = application || newFundingApplication(props.record.data.currency || '')
  editorMode.value = mode; editorSession.value++
}
watch(() => props.record.id, () => { editing.value = null; editingRecord.value = null })
watch(canWrite, allowed => { if (!allowed) { editing.value = null; editingRecord.value = null } })
function saved(record) { editing.value = null; editingRecord.value = null; emit('saved', record); emit('changed'); emit('notify', 'Funding application saved.') }
</script>
<template>
  <section class="funding-applications-panel" aria-label="Funding applications and payments">
    <header class="section-line"><div><h3>Our applications <span class="count-pill">{{ applications.length }}</span></h3><p>{{ applied ? `${applied} applied · decisions and payments below` : legacyStage ? 'Add the details behind the recorded stage' : 'Not applied yet' }}</p></div><NcButton v-if="canWrite" variant="secondary" size="small" :disabled="busy || applications.length >= 50" @click="open()"><template #icon><Icon name="plus" :size="16" /></template>{{ applications.length ? 'Add round' : 'Track application' }}</NcButton></header>
    <p v-if="legacyStage" class="application-history-note">This opportunity is marked {{ applicationStatusLabel(legacyStage).toLowerCase() }}. Add its application amount and dates to include it in financial totals.</p>
    <p v-else-if="!applications.length" class="application-empty-note">Track each submission here. Keep the amount requested, your decision and actual payments separate from the programme's available funding.</p>
    <article v-for="application in applications" :key="application.id" class="funding-application-card"
      :id="fullPage ? applicationAnchor(record.id, application.id) : undefined" :tabindex="fullPage ? -1 : undefined"
      @focus="fullPage && emit('focus-round')">
      <header><h4>{{ application.name }}</h4><span class="application-status" :class="application.status">{{ applicationStatusLabel(application) }}</span></header>
      <dl class="application-small-amounts"><div><dt>{{ applicationIsSubmitted(application) ? 'Applied for' : 'Planned request' }}</dt><dd>{{ applicationMoney(application.requestedAmount, application.currency) }}</dd></div><div v-if="application.status === 'awarded'"><dt>Awarded</dt><dd>{{ applicationMoney(application.awardedAmount, application.currency) }}</dd></div><div><dt>Received</dt><dd>{{ applicationMoney(applicationReceivedAmount(application), application.currency) }}</dd></div></dl>
      <p v-if="!applicationIsSubmitted(application)" class="application-detail-note">Requested amount is a draft and is not included in applied-for totals.</p>
      <p v-if="application.submittedAt" class="application-detail-note">Applied {{ taskScheduleLabel(application.submittedAt) }}<span v-if="application.reference"> · {{ application.reference }}</span></p>
      <p v-if="application.status === 'awarded' && applicationOutstandingAmount(application) !== null" class="application-detail-note">Still to receive: {{ applicationMoney(applicationOutstandingAmount(application), application.currency) }}</p>
      <p v-if="nextApplicationDate(application)" class="application-next-date" :class="{ overdue: nextApplicationDate(application).overdue }"><Icon name="clock" :size="16" />{{ nextApplicationDate(application).text }}</p>
      <details v-if="application.scheduledDates?.length || application.payments?.length || application.decisionAt || application.notes" class="application-saved-details"><summary>Dates, payments & notes</summary>
        <p v-if="application.decisionAt" class="application-detail-note">Decision received {{ taskScheduleLabel(application.decisionAt) }}</p>
        <ul v-if="application.scheduledDates?.length" class="application-history-list" aria-label="Saved application dates"><li v-for="date in application.scheduledDates" :key="date.id"><strong>{{ date.label }}</strong><time :datetime="date.dueAt">{{ taskScheduleLabel(date.dueAt) }} · {{ date.completed ? 'Completed' : 'To do' }}</time><p v-if="date.notes">{{ date.notes }}</p></li></ul>
        <h5 v-if="application.payments?.length">Payment ledger</h5><ul v-if="application.payments?.length" class="application-history-list" aria-label="Payments received"><li v-for="payment in application.payments" :key="payment.id"><strong>{{ applicationMoney(payment.amount, application.currency) }}</strong><span>{{ taskScheduleLabel(payment.receivedAt) }}<template v-if="payment.reference"> · {{ payment.reference }}</template></span><p v-if="payment.notes">{{ payment.notes }}</p></li></ul>
        <p v-if="application.notes" class="application-saved-notes">{{ application.notes }}</p>
      </details>
      <a v-if="safeUrl(application.sourceUrl)" :href="safeUrl(application.sourceUrl)" target="_blank" rel="noopener noreferrer">Open application link</a>
      <div class="application-actions" v-if="!fullPage || canWrite">
        <NcButton v-if="!fullPage" variant="secondary" size="small" :aria-label="`Open application ${application.name}`" @click="openApplicationRound(emit, record.id, application.id)">Open application</NcButton>
        <template v-if="canWrite">
        <NcButton v-if="application.status === 'draft'" variant="primary" size="small" :disabled="busy" @click="open(application, 'submitted')">Mark as applied</NcButton>
        <NcButton v-else-if="application.status === 'submitted'" variant="primary" size="small" :disabled="busy" @click="open(application, 'decision')">Record decision</NcButton>
        <NcButton v-else-if="application.status === 'awarded'" variant="secondary" size="small" :disabled="busy" @click="open(application, 'payment')">Record payment</NcButton>
        <NcButton variant="tertiary" size="small" :disabled="busy" @click="open(application)">Edit details</NcButton>
        <NcButton variant="tertiary" size="small" :disabled="busy" @click="open(application, 'dates')">Dates & work</NcButton>
        </template>
      </div>
    </article>
    <div v-if="canWrite && applications.length" class="application-related-actions"><NcButton variant="tertiary" size="small" @click="emit('create', 'task', record)">Add connected task</NcButton><NcButton variant="tertiary" size="small" @click="emit('create', 'document', record)">Link document</NcButton></div>
    <FundingApplicationEditor v-if="editing" :key="editorSession" :record="editingRecord" :application="editing" :mode="editorMode" :busy="busy" :save="save" @close="editing = null; editingRecord = null" @saved="saved" />
  </section>
</template>
