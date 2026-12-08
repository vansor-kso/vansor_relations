<script setup>
import { computed, nextTick, reactive, ref } from 'vue'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import NcButton from '@nextcloud/vue/components/NcButton'
import RecordPicker from '../forms/RecordPicker.vue'
import CustomDetails from '../forms/CustomDetails.vue'
import ScheduledDatesEditor from '../forms/ScheduledDatesEditor.vue'
import ProductAssessmentFields from '../products/ProductAssessmentFields.vue'
import { validateRecordDraft } from '../../lib/recordValidation.js'
import { DEFAULT_PRIORITY_WEIGHTS, FUNDING_DEMAND_OPTIONS, PRIORITY_CRITERIA, priorityBlockers, priorityScore } from '../../lib/funding/priorities.js'
import { PRODUCT_BUILTIN_KEYS, productPriorityRating } from '../../../shared/product-priority-rubric.js'
import { activeProductCriteria, productPriorityBlockers, productPriorityScore } from '../../lib/products/scoring.js'
const props = defineProps({ record: Object, records: Array, weights: Object, settings: Object, busy: Boolean, save: Function })
const emit = defineEmits(['close', 'saved'])
const draft = reactive(JSON.parse(JSON.stringify(props.record)))
draft.data.customFields = !draft.data.customFields || Array.isArray(draft.data.customFields) ? {} : draft.data.customFields
const formBody = ref(null)
const initial = JSON.stringify(draft); const step = ref(0); const error = ref(''); const confirmDiscard = ref(false)
const steps = ['The idea', 'Value & effort', 'Demand & direction', 'Review']
const linked = computed(() => props.records.find(record => record.id === draft.data.relatedId))
const funding = computed(() => draft.data.initiativeType === 'funding')
const rubric = computed(() => props.settings?.productPriorityRubric)
const criteria = computed(() => funding.value ? PRIORITY_CRITERIA : activeProductCriteria(rubric.value, props.weights))
const valueCriteria = computed(() => criteria.value.filter(item => ['valueScore', 'easeScore'].includes(item.key)))
const directionCriteria = computed(() => criteria.value.filter(item => !['valueScore', 'easeScore'].includes(item.key)))
const score = computed(() => funding.value ? priorityScore(draft, props.weights || DEFAULT_PRIORITY_WEIGHTS) : productPriorityScore(draft, rubric.value, props.weights))
const blockers = computed(() => funding.value ? priorityBlockers(draft, props.records) : productPriorityBlockers(draft, rubric.value, props.weights, props.records))
// Switching item type keeps previously entered product details available for correction.
const productKeys = ['trl', 'targetTrl', 'trlEvidence', 'productLine', 'topic', 'technologies', 'offeringType', 'revenueProbability', 'revenueHorizon', 'tamAmount', 'tamCurrency', 'tamBasis', 'marketEvidenceUrl', 'developmentCost', 'customerEvidence', 'strategicFitNotes']
const productContext = computed(() => !funding.value || productKeys.some(key => draft.data[key] != null && draft.data[key] !== ''))
const customDefinitions = computed(() => (props.settings?.customFields || []).filter(field => !['deckSource', 'calendarSource'].includes(field.key) && (!field.kinds?.length || field.kinds.includes('initiative'))))
const customDetailsOpen = ref(customDefinitions.value.some(field => field.required))
const customDetailsPanel = ref(null); const customError = ref('')
const builtInProblems = computed(() => validateRecordDraft(draft))
function close() { if (props.busy) return; if (JSON.stringify(draft) !== initial) confirmDiscard.value = true; else emit('close') }
function rating(event, key) {
  const value = event.target.value === '' ? null : Number(event.target.value)
  if (PRODUCT_BUILTIN_KEYS.includes(key)) draft.data[key] = value
  else { draft.data.priorityRatings ||= {}; draft.data.priorityRatings[key] = value }
}
function options(criterion) { return criterion.key === 'demandScore' && funding.value ? FUNDING_DEMAND_OPTIONS : criterion.options }
function question(criterion) { return criterion.key === 'demandScore' && funding.value ? 'Can we apply, with the right partners?' : criterion.question }
function number(event, key) { draft.data[key] = event.target.value === '' ? null : Number(event.target.value) }
function next() { error.value = ''; if (!draft.name.trim()) { error.value = 'Give this item a name.'; step.value = 0; return } step.value++ }
/** Custom fields belong to Review even if a field key matches a scoring question. */
function isCustomProblem(problem) {
  return problem.section === 'details' && customDefinitions.value.some(field => field.key === problem.field)
    && !builtInProblems.value.some(item => item.field === problem.field && item.message === problem.message)
}
/** Route a validation error to its step and reveal nested optional fields. */
async function revealProblem(problem) {
  const field = problem.field
  const first = ['name', 'initiativeType', 'productLine', 'trl', 'targetTrl', 'trlEvidence', 'topic', 'technologies', 'offeringType']
  const second = ['valueAmount', 'currency', 'valueBasis', 'valueScore', 'easeScore', 'effortDays', 'revenueProbability', 'revenueHorizon', 'developmentCost', 'tamAmount', 'tamCurrency', 'tamBasis', 'marketEvidenceUrl']
  const third = ['demandScore', 'fitScore', 'confidenceScore', 'priorityRatings', 'evidenceNotes', 'customerEvidence', 'strategicFitNotes']
  step.value = isCustomProblem(problem) ? 3 : first.includes(field) ? 0 : second.includes(field) ? 1 : third.includes(field) ? 2 : 3
  await nextTick()
  const control = [...(formBody.value?.querySelectorAll('[data-product-field]') || [])].find(element => element.dataset.productField === field)
  for (let ancestor = control; ancestor && ancestor !== formBody.value; ancestor = ancestor.parentElement) if (ancestor.tagName === 'DETAILS') ancestor.open = true
  control?.querySelector('input,select,textarea,summary')?.focus({ preventScroll: true })
  control?.scrollIntoView({ block: 'nearest' })
}
async function submit() {
  error.value = ''; customError.value = ''
  const problems = validateRecordDraft(draft, customDefinitions.value)
  if (problems.length) {
    const problem = problems[0]
    const customProblem = problems.find(isCustomProblem)
    if (customProblem) { customDetailsOpen.value = true; customError.value = customProblem.message }
    error.value = problem.message
    await revealProblem(problem)
    if (isCustomProblem(problem)) {
      await nextTick()
      customDetailsPanel.value?.querySelector('summary')?.focus({ preventScroll: true })
      customDetailsPanel.value?.scrollIntoView({ block: 'nearest' })
    }
    return
  }
  if (!draft.name.trim()) { error.value = 'Give this item a name.'; step.value = 0; return }
  if (Number.isFinite(draft.data.valueAmount) && !/^[A-Z]{3}$/.test(draft.data.currency || '')) { error.value = 'Choose a three-letter currency for the amount.'; step.value = 1; return }
  try { const saved = await props.save(JSON.parse(JSON.stringify(draft))); emit('saved', saved) }
  catch (failure) { error.value = failure.message }
}
</script>
<template>
  <NcDialog :open="true" :name="record.id ? 'Review priority' : funding ? 'Assess a funding opportunity' : 'Add a product or idea'" :no-close="busy" :close-on-click-outside="false" size="normal" class="vansor-dialog" @update:open="!$event && close()">
    <div class="vansor-ui priority-wizard">
      <div class="priority-progress" aria-label="Assessment progress"><span>Step {{ step + 1 }} of {{ steps.length }} · {{ steps[step] }}</span><progress :value="step + 1" :max="steps.length" :aria-label="`Assessment step ${step + 1} of ${steps.length}`" /></div>
      <form novalidate @submit.prevent="step === 3 ? submit() : next()">
        <div ref="formBody" class="modal-body">
          <div v-if="error" class="message error" role="alert">{{ error }}</div>
          <fieldset :disabled="busy">
            <section v-show="step === 0">
              <h2>What could we work on?</h2><p class="muted">Start with a name and a useful outcome. Readiness, estimates and ratings can stay unknown until you have evidence.</p>
              <label class="field-control field" data-product-field="name"><span>Name *</span><input v-model="draft.name" maxlength="255" placeholder="A clear name for the opportunity" /></label>
              <label class="field-control field"><span>What kind of item is this?</span><select v-model="draft.data.initiativeType"><option value="product">Product</option><option value="idea">Idea</option><option value="theme">Strategic theme</option><option value="funding">Funding application</option></select></label>
              <label class="field-control field"><span>What would we achieve?</span><textarea v-model="draft.data.description" rows="3" maxlength="20000" placeholder="The customer problem, useful outcome or application…" /></label>
              <ProductAssessmentFields v-if="productContext" :data="draft.data" section="profile" />
              <details class="priority-optional" :open="Boolean(draft.data.relatedId || draft.data.relatedIds?.length)"><summary>Connect customers, partners & work <span>Optional</span></summary><RecordPicker v-model="draft.data.relatedId" :records="records" :exclude-ids="[draft.id].filter(Boolean)" label="Funding, customer or project" /><div class="product-extra-connections"><RecordPicker v-model="draft.data.relatedIds" :records="records" :exclude-ids="[draft.id, draft.data.relatedId].filter(Boolean)" multiple label="Additional customers, partners, funding or work" /></div><p v-if="linked?.kind === 'funding'" class="field-hint">Linked funding: {{ linked.name }}. Its dates and documents remain connected.</p></details>
            </section>
            <section v-show="step === 1">
              <h2>What value could it create?</h2><p class="muted">Use the benefit to your organisation. Keep the amount and its basis clear; different currencies are not added together.</p>
              <div class="field-grid"><label class="field-control field" data-product-field="valueAmount"><span>Potential value (optional)</span><input type="number" min="0" max="1000000000000" step="any" :value="draft.data.valueAmount" placeholder="Unknown is okay" @input="number($event, 'valueAmount')" /></label><label class="field-control field" data-product-field="currency"><span>Currency</span><input v-model="draft.data.currency" maxlength="3" placeholder="EUR, DKK, SEK…" @input="draft.data.currency = draft.data.currency.toUpperCase()" /></label></div>
              <label class="field-control field" data-product-field="valueBasis"><span>What does this money represent?</span><input v-model="draft.data.valueBasis" placeholder="e.g. first-year margin, grant to us, annual saving" maxlength="2000" /></label>
              <label v-for="criterion in valueCriteria" :key="criterion.key" class="field-control field" :data-product-field="criterion.key"><span>{{ criterion.question }}<small v-if="!funding"> · {{ criterion.weight }}% of score</small></span><select :value="productPriorityRating(draft, criterion.key) ?? ''" @change="rating($event, criterion.key)"><option value="">We don’t know yet</option><option v-for="(label,index) in criterion.options" :key="index" :value="index">{{ index }} · {{ label }}</option></select></label>
              <ProductAssessmentFields v-if="productContext" :data="draft.data" section="commercial" />
              <details class="priority-optional" :open="Number.isFinite(draft.data.effortDays)"><summary>Detailed effort estimate <span>Optional</span></summary><label class="field-control field" data-product-field="effortDays"><span>Person-days</span><input type="number" min="0" max="100000" step="any" :value="draft.data.effortDays" @input="number($event, 'effortDays')" /></label></details>
            </section>
            <section v-show="step === 2">
              <h2>Do we have a reason to do this now?</h2><p class="muted">Choose the closest answer. Mark unknowns honestly; a promising idea can still need more research.</p>
              <p v-if="!funding" class="field-hint">These are your team’s active scoring questions. Managers can change them under Products & ideas → Advanced scoring settings.</p>
              <label v-for="criterion in directionCriteria" :key="criterion.key" class="field-control field" :data-product-field="PRODUCT_BUILTIN_KEYS.includes(criterion.key) ? criterion.key : 'priorityRatings'"><span>{{ question(criterion) }}<small v-if="!funding"> · {{ criterion.weight }}% of score</small></span><select :value="productPriorityRating(draft, criterion.key) ?? ''" @change="rating($event, criterion.key)"><option value="">We don’t know yet</option><option v-for="(label,index) in options(criterion)" :key="index" :value="index">{{ index }} · {{ label }}</option></select></label>
              <ProductAssessmentFields v-if="productContext" :data="draft.data" section="evidence" />
              <details class="priority-optional" :open="Boolean(draft.data.evidenceNotes)"><summary>Supporting evidence <span>Optional</span></summary><label class="field-control field"><span>What supports these answers?</span><textarea v-model="draft.data.evidenceNotes" rows="3" maxlength="20000" placeholder="Customer conversation, funder guidance, prototype, estimate…" /></label></details>
            </section>
            <section v-show="step === 3">
              <h2>{{ draft.name || 'Your assessment' }}</h2>
              <div class="priority-preview"><strong>{{ score.score === null ? `${score.lower}–${score.upper}` : score.score }}<small> / 100</small></strong><div><b>{{ score.score === null ? 'Assessment incomplete' : 'Calculated priority score' }}</b><p>{{ score.answered }} of {{ score.total }} questions answered. {{ score.score === null ? 'The range shows the possible result of the unknown answers.' : 'The overview updates automatically when this is saved.' }}</p></div></div>
              <details class="priority-optional"><summary>How this score was calculated</summary><div class="priority-breakdown-wrap">              <table class="priority-breakdown"><thead><tr><th>Question</th><th>Rating</th><th>Weight</th><th>Points</th></tr></thead><tbody><tr v-for="part in score.contributions" :key="part.key"><td>{{ part.label }}</td><td>{{ part.rating === null ? 'Unknown' : `${part.rating} / 5` }}</td><td>{{ part.weight }}%</td><td>{{ part.points ?? '—' }}</td></tr></tbody></table>
              <p class="field-hint">Score = sum of (rating ÷ 5 × weight). This is a team decision aid; it does not estimate revenue or a funding award probability. TRL is assessed separately.</p>
</div></details>
              <div v-if="blockers.length" class="message error"><strong>Resolve before committing</strong><p v-for="blocker in blockers" :key="blocker">{{ blocker }}</p></div>
              <label class="field-control field"><span>Decision / next action</span><textarea v-model="draft.data.decisionNotes" rows="2" maxlength="20000" placeholder="What should happen next, and what must we check?" /></label>
              <div class="field-grid"><label class="field-control field"><span>Stage</span><select v-model="draft.data.stage"><option value="idea">Idea</option><option value="evaluating">Evaluating</option><option value="planned">Planned</option><option value="in-progress">In progress</option><option value="completed">Completed</option><option value="parked">Parked</option></select></label><label class="field-control field" data-product-field="dueAt"><span>Decision / delivery date</span><input v-model="draft.data.dueAt" type="date" /></label></div>
              <details class="priority-optional product-schedule-options"><summary>{{ funding ? 'Planning dates & milestones' : 'Roadmap dates & milestones' }} <span>Optional</span></summary><div class="field-grid"><label class="field-control field" data-product-field="startAt"><span>Planned work starts</span><input v-model="draft.data.startAt" type="date" /></label><label class="field-control field" data-product-field="endAt"><span>Planned work ends</span><input v-model="draft.data.endAt" type="date" /></label></div><div class="product-wizard-dates" data-product-field="scheduledDates"><ScheduledDatesEditor v-model="draft.data.scheduledDates" :disabled="busy" /></div></details>
              <details ref="customDetailsPanel" class="priority-optional" :open="customDetailsOpen" @toggle="customDetailsOpen = $event.target.open"><summary>Additional team details <span>{{ customDefinitions.some(field => field.required) ? 'Includes required fields' : 'Optional' }}</span></summary><p v-if="customError" class="message error" role="alert">{{ customError }}</p><CustomDetails v-model="draft.data.customFields" :definitions="customDefinitions" :disabled="busy" /></details>
            </section>
          </fieldset>
        </div>
        <footer class="modal-footer"><span class="muted">Step {{ step + 1 }} of 4</span><div><NcButton variant="secondary" type="button" :disabled="busy" @click="step ? step-- : close()">{{ step ? 'Back' : 'Cancel' }}</NcButton><NcButton v-if="step < 3 && draft.name.trim()" variant="tertiary" type="button" :disabled="busy" @click="submit">Save for later</NcButton><NcButton variant="primary" type="submit" :disabled="busy">{{ busy ? 'Saving…' : step === 3 ? (funding ? 'Save assessment' : 'Save product or idea') : 'Continue' }}</NcButton></div></footer>
      </form>
    </div>
  </NcDialog>
  <NcDialog v-if="confirmDiscard" :open="true" name="Discard this assessment?" class="vansor-dialog" @update:open="confirmDiscard = false"><p>Your answers have not been saved.</p><template #actions><NcButton variant="secondary" @click="confirmDiscard = false">Keep editing</NcButton><NcButton variant="error" @click="emit('close')">Discard changes</NcButton></template></NcDialog>
</template>

<style scoped>
.product-wizard-dates{margin-top:20px}.product-extra-connections{margin-top:16px}.priority-wizard fieldset{min-width:0}.priority-wizard .field-grid>*{min-width:0}.priority-wizard input,.priority-wizard select,.priority-wizard textarea{min-width:0;max-width:100%}
</style>
