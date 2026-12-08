<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import ProductCriterionEditor from './ProductCriterionEditor.vue'
import { api } from '../../lib/api.js'
import { defaultProductPriorityRubric, MAX_PRODUCT_CRITERIA, normalizeProductPriorityRubric, resolveProductPriorityRubric } from '../../../shared/product-priority-rubric.js'

const props = defineProps({ rubric: Object, weights: Object, canManage: Boolean })
const emit = defineEmits(['saved', 'notify'])
const defaults = defaultProductPriorityRubric()
const current = computed(() => resolveProductPriorityRubric(props.rubric, props.weights))
const currentSnapshot = computed(() => JSON.stringify(current.value))
const draft = ref(structuredClone(current.value))
const busy = ref(false); const error = ref(''); const saved = ref(false)
let controller
const changed = computed(() => JSON.stringify(draft.value) !== currentSnapshot.value)
const weightTotal = computed(() => draft.value.criteria.reduce((sum, item) => sum + (item.enabled && typeof item.weight === 'number' ? item.weight : 0), 0))
const validation = computed(() => {
  try { normalizeProductPriorityRubric(draft.value); return '' }
  catch (failure) { return failure.message }
})
// Bootstrap refreshes replace objects even when the saved rubric has not changed.
watch(currentSnapshot, value => { draft.value = JSON.parse(value) })
onBeforeUnmount(() => controller?.abort())

/** Definitions are a draft until an authorized manager explicitly saves them. */
function restoreDefaults() { draft.value = defaultProductPriorityRubric(); error.value = ''; saved.value = false }
function cancel() { draft.value = structuredClone(current.value); error.value = ''; saved.value = false }
function addCriterion() {
  if (draft.value.criteria.length >= MAX_PRODUCT_CRITERIA) return
  draft.value.criteria.push({ key: `custom_${crypto.randomUUID().replaceAll('-', '')}`, label: 'New criterion', question: 'How strongly does this meet our criterion?', enabled: true, weight: 0, options: ['None', 'Very low', 'Low', 'Moderate', 'High', 'Very high'] })
  saved.value = false
}
/** Patch only the product rubric; funding and all unrelated settings remain untouched. */
async function save() {
  if (!props.canManage || validation.value || busy.value) return
  busy.value = true; error.value = ''; saved.value = false; controller = new AbortController()
  try {
    const rubric = normalizeProductPriorityRubric(draft.value)
    const result = await api('/settings', { method: 'PUT', body: { productPriorityRubric: rubric }, signal: controller.signal })
    if (controller.signal.aborted) return
    const savedRubric = normalizeProductPriorityRubric(result.settings?.productPriorityRubric ?? result.productPriorityRubric ?? rubric)
    // A normalized no-op save may not change currentSnapshot, so reset explicitly.
    draft.value = structuredClone(savedRubric)
    emit('saved', savedRubric)
    saved.value = true
    emit('notify', 'Product scoring saved. Product priorities and overviews now use these criteria.')
  } catch (failure) { if (!controller.signal.aborted) error.value = failure.message }
  finally { if (!controller.signal.aborted) busy.value = false }
}
</script>

<template>
  <details class="product-scoring-settings">
    <summary><span>Advanced scoring settings</span><small>{{ current.criteria.filter(item => item.enabled && item.weight > 0).length }} active criteria · team-wide</small></summary>
    <div class="scoring-content">
      <header><h3>Define how your team prioritises</h3><p>Choose the questions that matter and how much each contributes. The same saved score is used in product rankings, the top-three shortlist and the workspace overview.</p></header>
      <div class="scoring-formula"><strong>Score = sum of (rating ÷ 5 × weight)</strong><p>Ratings are whole numbers from 0 to 5. Enabled weights must total 100%. Unknown answers produce a range; disabled and 0%-weight criteria do not affect the score.</p></div>
      <details class="scoring-defaults"><summary>Factory defaults · 25 / 15 / 20 / 30 / 10</summary><dl><div v-for="criterion in defaults.criteria" :key="criterion.key"><dt>{{ criterion.label }}</dt><dd>{{ criterion.weight }}%</dd></div></dl><p>All five questions start enabled. Current/target TRL and money estimates stay separate from the score.</p></details>
      <p v-if="!rubric" class="scoring-note">Your current scores use the existing workspace percentages. Saving here creates independent product scoring; funding assessments keep their existing settings.</p>
      <p v-else class="scoring-note">These settings apply to products, ideas and themes. Funding assessments have their own scoring settings.</p>
      <p v-if="!canManage" class="scoring-note">A workspace manager can change these settings. You can inspect the current questions and defaults below.</p>
      <form novalidate @submit.prevent="save">
        <div class="scoring-criteria"><ProductCriterionEditor v-for="criterion in draft.criteria" :key="criterion.key" :criterion="criterion" :disabled="!canManage || busy" @remove="draft.criteria = draft.criteria.filter(item => item.key !== criterion.key)" /></div>
        <div v-if="canManage" class="scoring-add-row"><NcButton variant="secondary" :disabled="busy || draft.criteria.length >= MAX_PRODUCT_CRITERIA" @click="addCriterion">Add a criterion</NcButton><small>{{ draft.criteria.length }} / {{ MAX_PRODUCT_CRITERIA }} criteria</small></div>
        <p class="scoring-note">Existing answers are kept when questions change or criteria are disabled. Re-review answers if you change their meaning. Removing a custom criterion preserves its saved answers for export; restore its stable identifier to use them again.</p>
        <div v-if="validation || error" class="message error" role="alert">{{ error || validation }}</div>
        <p v-if="saved && !changed" class="scoring-success" role="status">Saved. All product summaries now use these settings.</p>
        <footer v-if="canManage" class="scoring-actions"><strong :class="{ invalid: weightTotal !== 100 }">Enabled weight: {{ weightTotal }} / 100%</strong><div><NcButton variant="tertiary" :disabled="busy" @click="restoreDefaults">Restore defaults</NcButton><NcButton v-if="changed" variant="secondary" :disabled="busy" @click="cancel">Discard changes</NcButton><NcButton variant="primary" type="submit" :disabled="busy || Boolean(validation) || (!changed && Boolean(rubric))">{{ busy ? 'Saving…' : 'Save scoring settings' }}</NcButton></div></footer>
      </form>
    </div>
  </details>
</template>

<style scoped>
.product-scoring-settings{margin:0 0 24px;border:1px solid var(--color-border,#ddd);border-radius:var(--border-radius-large,12px)}.product-scoring-settings>summary{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;cursor:pointer;list-style:inside;font-weight:600}.product-scoring-settings>summary:before{content:'▸';margin-right:0}.product-scoring-settings[open]>summary:before{content:'▾'}.product-scoring-settings>summary>span{flex:1}.product-scoring-settings>summary small{font-weight:400;color:var(--color-text-maxcontrast,#666)}.scoring-content{padding:0 18px 18px}.scoring-content h3{margin:8px 0;font-size:18px}.scoring-content p{line-height:1.55}.scoring-formula{padding:14px 16px;margin:16px 0;background:var(--color-primary-element-light,#e8f3f6);border-radius:8px}.scoring-formula p{margin:8px 0 0}.scoring-defaults{padding:10px 0}.scoring-defaults summary{cursor:pointer;font-weight:600}.scoring-defaults dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px}.scoring-defaults dl>div{border:1px solid var(--color-border,#ddd);border-radius:8px;padding:12px}.scoring-defaults dt{font-size:13px}.scoring-defaults dd{margin:6px 0 0;font-size:22px;font-weight:600}.scoring-note,.scoring-add-row small{color:var(--color-text-maxcontrast,#666);font-size:13px}.scoring-criteria{display:grid;gap:16px;margin-top:18px}.scoring-add-row,.scoring-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:16px}.scoring-actions{justify-content:space-between;border-top:1px solid var(--color-border,#ddd);padding-top:16px}.scoring-actions>div{display:flex;flex-wrap:wrap;gap:8px}.scoring-actions .invalid{color:var(--color-error,#b42318)}.scoring-success{color:var(--color-success,#2e7d32)}@media(max-width:650px){.product-scoring-settings>summary{align-items:flex-start;flex-wrap:wrap}.product-scoring-settings>summary small{flex-basis:100%}.scoring-content{padding:0 12px 12px}}
</style>
