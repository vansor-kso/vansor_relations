<script setup>
import { computed, nextTick, reactive, ref } from 'vue'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import ScheduledDatesEditor from '../forms/ScheduledDatesEditor.vue'
import ScheduleField from '../forms/ScheduleField.vue'
import { DATE_TODAY } from '../../lib/model.js'
import { APPLICATION_STATUSES, applicationValidation, newFundingApplication, newFundingPayment } from '../../lib/funding/applications.js'
import { recordWithApplication } from '../../lib/funding/application-ui.js'
import '../../styles/funding-applications.css'

const props = defineProps({ record: { type: Object, required: true }, application: Object, mode: String, save: { type: Function, required: true }, busy: Boolean })
const emit = defineEmits(['close', 'saved'])
// An editor session always saves against the revision it opened, even after refresh.
const sourceRecord = JSON.parse(JSON.stringify(props.record))
const draft = reactive(JSON.parse(JSON.stringify(props.application || newFundingApplication(sourceRecord.data.currency || ''))))
draft.name ||= 'Application'
draft.payments ||= []; draft.scheduledDates ||= []
if (props.mode === 'submitted') { draft.status = 'submitted'; draft.submittedAt ||= DATE_TODAY() }
const initial = JSON.stringify(draft)
const active = ref(false); const error = ref(''); const confirmDiscard = ref(false)
const formBody = ref(null); const datesOpen = ref(props.mode === 'dates'); const paymentsOpen = ref(props.mode === 'payment')
const detailsOpen = ref(false)
const saving = computed(() => props.busy || active.value)
const hasApplied = computed(() => draft.status !== 'draft' || Boolean(draft.submittedAt))
const decided = computed(() => ['awarded', 'rejected'].includes(draft.status))
const title = computed(() => props.mode === 'decision' ? 'Record the funding decision' : props.mode === 'payment' ? 'Record a funding payment' : sourceRecord.data.applications?.some(item => item.id === draft.id) ? 'Update funding application' : 'Track a funding application')
const statusLabels = { draft: 'Not applied yet · Preparing', submitted: 'Applied · Awaiting an answer', awarded: 'Yes · We received an award', rejected: 'No · Not awarded', withdrawn: 'Withdrawn' }

/** Empty numeric fields remain unknown; a genuine zero is kept. */
function number(event, object, key) { object[key] = event.target.validity?.badInput ? Number.NaN : event.target.value === '' ? null : Number(event.target.value) }
/** An explicit status change never marks deadlines or linked tasks complete. */
function statusChanged() {
  if (draft.status === 'submitted' && !draft.submittedAt) draft.submittedAt = DATE_TODAY()
}
function addPayment() { if (draft.payments.length < 100) { draft.payments.push(newFundingPayment()); paymentsOpen.value = true } }
function close() { if (saving.value) return; if (JSON.stringify(draft) !== initial) confirmDiscard.value = true; else emit('close') }
/** Reveal the section containing a failed field and keep all draft answers intact. */
async function reveal(field = '') {
  if (field.includes('payments')) paymentsOpen.value = true
  if (field.includes('scheduledDates')) datesOpen.value = true
  if (/reference|sourceUrl|notes/.test(field)) detailsOpen.value = true
  await nextTick()
  const key = field.replace(/^applications\.0\./, '').split('.')[0]
  const target = [...(formBody.value?.querySelectorAll('[data-application-field]') || [])].find(element => element.dataset.applicationField === key)
  target?.querySelector('input,select,textarea,summary')?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'nearest' })
}
async function submit() {
  if (saving.value) return
  error.value = ''
  const problems = applicationValidation(draft)
  if (problems.length) { error.value = problems[0].message; await reveal(problems[0].field); return }
  active.value = true
  try { const saved = await props.save(recordWithApplication(sourceRecord, draft)); emit('saved', saved) }
  catch (failure) { error.value = failure.message + (failure.status === 409 ? ' Your draft is preserved. Close it and refresh to load the latest version.' : ''); await reveal(failure.details?.field || '') }
  finally { active.value = false }
}
</script>
<template>
  <NcDialog :open="true" :name="title" :no-close="saving" :close-on-click-outside="false" size="normal" class="vansor-dialog" @update:open="!$event && close()">
    <form class="vansor-ui record-form funding-application-editor" novalidate @submit.prevent="submit">
      <div ref="formBody" class="modal-body">
        <p class="application-parent">{{ sourceRecord.name }}</p>
        <p class="application-intro">Keep this submission, its decision, payments and remaining work together. Add another application for a later round.</p>
        <div v-if="error" class="message error" role="alert">{{ error }}</div>
        <fieldset :disabled="saving">
          <label class="field field-control" data-application-field="name"><span>Application / round name *</span><input v-model="draft.name" maxlength="255" placeholder="For example, 2027 prototype application" /></label>
          <label class="field field-control" data-application-field="status"><span>{{ mode === 'decision' ? 'Did we receive an award?' : 'Application progress' }}</span><select v-model="draft.status" @change="statusChanged"><option v-for="status in APPLICATION_STATUSES" :key="status.id" :value="status.id">{{ statusLabels[status.id] || status.label }}</option></select></label>
          <div class="field-grid">
            <label class="field field-control" data-application-field="requestedAmount"><span>Amount we are applying for</span><input :value="draft.requestedAmount" type="number" min="0" max="1000000000000" step="any" placeholder="Not recorded yet" @input="number($event, draft, 'requestedAmount')" /></label>
            <label class="field field-control" data-application-field="currency"><span>Application currency</span><input v-model="draft.currency" maxlength="3" placeholder="EUR, DKK, SEK…" @input="draft.currency = draft.currency.toUpperCase()" /></label>
          </div>
          <div v-if="hasApplied" class="field-grid">
            <div class="field" data-application-field="submittedAt"><ScheduleField v-model="draft.submittedAt" label="Submitted on" :disabled="saving" /></div>
            <div class="field" data-application-field="decisionExpectedAt"><ScheduleField v-model="draft.decisionExpectedAt" label="Expected answer" :disabled="saving" /></div>
          </div>
          <div v-if="decided || draft.awardedAmount != null || draft.decisionAt" class="application-decision">
            <p v-if="draft.status === 'awarded'">You are recording that this application was awarded. Add payments separately when the money arrives.</p>
            <div class="field-grid">
              <label v-if="draft.status === 'awarded' || draft.awardedAmount != null" class="field field-control" data-application-field="awardedAmount"><span>Amount awarded to us</span><input :value="draft.awardedAmount" type="number" min="0" max="1000000000000" step="any" placeholder="Not confirmed yet" @input="number($event, draft, 'awardedAmount')" /></label>
              <div class="field" data-application-field="decisionAt"><ScheduleField v-model="draft.decisionAt" label="Decision received on" :disabled="saving" /></div>
            </div>
          </div>
          <details class="application-disclosure" :open="datesOpen" data-application-field="scheduledDates" @toggle="datesOpen = $event.target.open"><summary>Deadlines & remaining work <span>{{ draft.scheduledDates.length }} dates</span></summary><p>Submission or an award does not complete these dates. Add reports, contracts, reviews and payment claims here.</p><ScheduledDatesEditor v-model="draft.scheduledDates" :disabled="saving" /></details>
          <details class="application-disclosure" :open="paymentsOpen" data-application-field="payments" @toggle="paymentsOpen = $event.target.open"><summary>Payments received <span>{{ draft.payments.length }} entries</span></summary><p>Record money that has actually arrived, in this application's currency. Partial payments remain separate.</p>
            <article v-for="(payment, index) in draft.payments" :key="payment.id" class="application-payment-row">
              <header><h4>Payment {{ index + 1 }}</h4><NcButton variant="tertiary" size="small" :aria-label="`Remove payment ${index + 1}`" @click="draft.payments.splice(index, 1)"><template #icon><Icon name="trash" :size="16" /></template>Remove</NcButton></header>
              <div class="field-grid"><label class="field field-control"><span>Amount received *</span><input :value="payment.amount" type="number" min="0" max="1000000000000" step="any" @input="number($event, payment, 'amount')" /></label><div class="field"><ScheduleField v-model="payment.receivedAt" label="Received on *" :disabled="saving" /></div></div>
              <label class="field field-control"><span>Payment reference</span><input v-model="payment.reference" maxlength="2000" placeholder="Bank reference, instalment or claim number" /></label>
              <details><summary>Payment notes</summary><label class="field field-control"><span>Notes</span><textarea v-model="payment.notes" rows="2" maxlength="4000" /></label></details>
            </article>
            <NcButton variant="secondary" size="small" :disabled="draft.payments.length >= 100" @click="addPayment"><template #icon><Icon name="plus" :size="16" /></template>Add payment</NcButton>
          </details>
          <details class="application-disclosure" :open="detailsOpen" @toggle="detailsOpen = $event.target.open"><summary>Reference, link & notes <span>Optional</span></summary>
            <label class="field field-control" data-application-field="reference"><span>Application reference</span><input v-model="draft.reference" maxlength="2000" /></label>
            <label class="field field-control" data-application-field="sourceUrl"><span>Application portal or proposal link</span><input v-model="draft.sourceUrl" type="url" maxlength="2000" placeholder="https://…" /></label>
            <label class="field field-control" data-application-field="notes"><span>Application notes</span><textarea v-model="draft.notes" rows="4" maxlength="4000" placeholder="Conditions, decision context, next action…" /></label>
            <p>Use the funding record's Documents and Work sections for Nextcloud files, Deck tasks and other connected records.</p>
          </details>
        </fieldset>
      </div>
      <footer class="modal-footer"><span class="muted">The opportunity and existing tasks stay connected.</span><div><NcButton variant="secondary" type="button" :disabled="saving" @click="close">Cancel</NcButton><NcButton variant="primary" type="submit" :disabled="saving">{{ saving ? 'Saving…' : 'Save application' }}</NcButton></div></footer>
    </form>
  </NcDialog>
  <NcDialog v-if="confirmDiscard" :open="true" name="Discard application changes?" class="vansor-dialog" @update:open="confirmDiscard = false"><p>Your changes have not been saved.</p><template #actions><NcButton variant="secondary" @click="confirmDiscard = false">Keep editing</NcButton><NcButton variant="error" @click="emit('close')">Discard changes</NcButton></template></NcDialog>
</template>
