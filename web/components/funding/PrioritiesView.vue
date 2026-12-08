<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { api } from '../../lib/api.js'
import { DATE_TODAY, dateLabel, money, titleCase } from '../../lib/model.js'
import { DEFAULT_PRIORITY_WEIGHTS, PRIORITY_CRITERIA, rankPriorities, validWeights } from '../../lib/funding/priorities.js'
import { deadlineSummary, nextFundingDeadline } from '../../lib/funding/model.js'
const props = defineProps({ records: Array, allRecords: Array, weights: Object, canEdit: Boolean, canManage: Boolean, search: { type: String, default: '' } })
const emit = defineEmits(['assess', 'select', 'create', 'weights', 'rubric', 'notify'])
const candidateLimit = ref(6); const showRubric = ref(false); const rubricBusy = ref(false); const rubricError = ref('')
const customWeights = reactive({ ...DEFAULT_PRIORITY_WEIGHTS, ...props.weights }); const controller = new AbortController()
const ranked = computed(() => rankPriorities(props.records.filter(record => record.data?.initiativeType === 'funding' && record.status !== 'cancelled'), props.weights, props.allRecords))
const assessedIds = computed(() => new Set(props.allRecords.filter(record => record.kind === 'initiative' && record.data.initiativeType === 'funding' && !['archived', 'cancelled'].includes(record.status) && !record.deletedAt).map(record => record.data.relatedId).filter(Boolean)))
/** Show the nearest upcoming application dates first, with stable title ordering. */
const candidates = computed(() => {
  const today = DATE_TODAY()
  return props.records.filter(record => record.kind === 'funding' && record.status !== 'archived' && !record.deletedAt && !assessedIds.value.has(record.id))
    .map(record => {
      const phase = nextFundingDeadline(record, today)
      const upcoming = phase?.dueAt >= today && ['confirmed', 'provisional', 'planned', 'window'].includes(phase.dateStatus)
      return { record, sortDate: upcoming ? phase.dueAt : '9999-12-31' }
    })
    .sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.record.name.localeCompare(b.record.name))
    .map(item => item.record)
})
const ready = computed(() => ranked.value.filter(item => item.score !== null && !item.blockers.length && !['completed','parked'].includes(item.record.data.stage)))
const ranks = computed(() => new Map(ready.value.map((item,index) => [item.record.id, index + 1])))
const valueLabel = record => Number.isFinite(record.data.valueAmount) && record.data.currency ? money(record.data.valueAmount, record.data.currency) : 'Value to estimate'
/** Start in the visible category so the saved assessment stays in the same context. */
function createAssessment() { emit('create', 'initiative', null, { initiativeType: 'funding' }) }
async function saveWeights() {
  if (!validWeights(customWeights)) { rubricError.value = 'Use whole-number weights from 0 to 100, adding up to 100%.'; return }
  rubricBusy.value = true; rubricError.value = ''
  try {
    const result = await api('/settings', { method: 'PUT', body: { priorityWeights: { ...customWeights } }, signal: controller.signal })
    if (!controller.signal.aborted) {
      emit('weights', result.settings?.priorityWeights || result.priorityWeights || { ...customWeights })
      const productRubric = result.settings?.productPriorityRubric ?? result.productPriorityRubric
      if (productRubric) emit('rubric', productRubric)
      emit('notify', 'Funding weights saved. Product scores keep their own settings.')
    }
  }
  catch (error) { if (error.name !== 'AbortError') rubricError.value = error.message }
  finally { rubricBusy.value = false }
}
watch(() => props.weights, weights => Object.assign(customWeights, DEFAULT_PRIORITY_WEIGHTS, weights))
watch(() => props.search, () => { candidateLimit.value = 6 })
onBeforeUnmount(() => controller.abort())
</script>
<template>
  <section class="priorities-page">
    <div class="priority-heading"><div><h2>Choose which funding to pursue</h2><p>Compare opportunities and choose the next application to prepare.</p></div><NcButton v-if="canEdit" variant="primary" @click="createAssessment"><template #icon><Icon name="plus" /></template>Assess funding</NcButton></div>
    <div class="priority-toolbar"><p class="priority-result-count">{{ ranked.length }} assessed · {{ ready.length }} ready to compare</p><NcButton variant="tertiary" size="small" :aria-expanded="showRubric" @click="showRubric = !showRubric">How scores work</NcButton></div>
    <section v-if="showRubric" class="priority-rubric">
      <h3>The funding decision rubric</h3><p>Each answer is rated from 0 to 5. We multiply each rating by its weight, divide by 5 and add the points. Missing answers show a possible range. A high score does not override eligibility or feasibility blockers.</p>
      <details class="priority-weight-settings"><summary>{{ canManage ? 'Adjust funding scoring weights' : 'View funding scoring weights' }}</summary><form @submit.prevent="saveWeights"><div class="priority-weight-fields"><label v-for="criterion in PRIORITY_CRITERIA" :key="criterion.key" class="field-control"><span>{{ criterion.label }}</span><input v-model.number="customWeights[criterion.key]" type="number" min="0" max="100" step="1" :disabled="!canManage || rubricBusy" /><small>% of total</small></label></div><div class="section-line"><span>Total: {{ Object.values(customWeights).reduce((sum,value) => sum + Number(value || 0), 0) }}%</span><NcButton v-if="canManage" type="submit" variant="secondary" :disabled="rubricBusy">{{ rubricBusy ? 'Saving…' : 'Save funding weights' }}</NcButton></div><p v-if="rubricError" class="danger-text" role="alert">{{ rubricError }}</p></form></details>
      <p class="field-hint">Money is recorded with its currency and basis. Scores use your value judgement, so a large consortium budget cannot automatically outrank a smaller grant to your organisation.</p>
    </section>
    <div v-if="ranked.length" class="priority-table-wrap"><table class="priority-table"><colgroup><col class="priority-col-score" /><col /><col class="priority-col-timing" /><col class="priority-col-action" /></colgroup><thead><tr><th scope="col">Priority</th><th scope="col">Item & next action</th><th scope="col">Stage / date</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody><tr v-for="item in ranked" :key="item.record.id">
      <td data-label="Priority"><span class="priority-rank">{{ ranks.get(item.record.id) ? `Rank ${ranks.get(item.record.id)}` : 'Not ranked' }}</span><strong class="priority-number">{{ item.score === null ? `${item.lower}–${item.upper}` : item.score }}</strong><small> / 100</small><span v-if="item.score === null" class="priority-incomplete">{{ item.answered }}/5 answers</span></td>
      <td class="priority-name" data-label="Item & next action"><button class="text-button" @click="emit('select', item.record.id)">{{ item.record.name }}</button><p>{{ item.record.data.decisionNotes || 'Add the next action when you review this assessment.' }}</p><p v-for="blocker in item.blockers" :key="blocker" class="danger-text">{{ blocker }}</p><details class="priority-row-details"><summary>Value & context</summary><small>{{ titleCase(item.record.data.initiativeType) }} · {{ item.record.ownerName || 'Owner not set' }}</small><span>{{ valueLabel(item.record) }}</span><small>{{ item.record.data.valueBasis || 'Value basis not set' }}</small><small v-if="Number.isFinite(item.record.data.effortDays)">{{ item.record.data.effortDays }} person-days</small></details></td>
      <td data-label="Stage / date">{{ titleCase(item.record.data.stage || 'evaluating') }}<small>{{ item.record.data.dueAt ? dateLabel(item.record.data.dueAt) : 'No date set' }}</small></td>
      <td class="priority-action-cell"><NcButton v-if="canEdit" variant="secondary" size="small" :aria-label="`Review funding priority for ${item.record.name}`" @click="emit('assess', item.record)">Review</NcButton></td>
    </tr></tbody></table></div>
    <div v-else class="priority-empty"><Icon name="target" :size="36" /><h3>No funding assessed yet</h3><p>Answer five short questions. The item appears here automatically, with its score, missing evidence and next action.</p></div>
    <details v-if="candidates.length" class="priority-candidates" :open="!ranked.length">
      <summary>Funding to assess <span>{{ candidates.length }}</span></summary>
      <p class="muted">Choose an opportunity to answer the five priority questions. Nearest application dates come first.</p>
      <div class="priority-candidate-grid"><article v-for="record in candidates.slice(0, candidateLimit)" :key="record.id"><small>{{ record.data.country || record.data.sourceReference }}</small><button class="text-button" @click="emit('select', record.id)">{{ record.name }}</button><span>{{ deadlineSummary(record) }}</span><NcButton v-if="canEdit" size="small" variant="secondary" @click="emit('assess', record)">Assess application</NcButton></article></div>
      <NcButton v-if="candidates.length > candidateLimit" variant="tertiary" @click="candidateLimit += 6">Show more opportunities</NcButton>
    </details>
  </section>
</template>
