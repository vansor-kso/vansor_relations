<script setup>
import { computed } from 'vue'
import ProductLinks from './ProductLinks.vue'
import ProductDiagrams from './ProductDiagrams.vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { productVisuals } from '../../lib/products/visuals.js'
import { TRL_LEVELS, trlLabel } from '../../lib/products/roadmap.js'
import { money } from '../../lib/model.js'

const props = defineProps({ record: Object, records: { type: Array, default: () => [] }, rubric: Object, weights: Object, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['edit', 'assess', 'select', 'documents'])
const model = computed(() => productVisuals(props.record, props.records, props.rubric, props.weights))
const scoreLabel = computed(() => model.value.priority.score ?? `${model.value.priority.lower}–${model.value.priority.upper}`)
</script>

<template>
  <section class="product-visuals" aria-label="Product diagrams and assessment">
    <ProductDiagrams :record="record" :groups="model.groups" :can-edit="canEdit" :busy="busy"
      @select="emit('select', $event)" @edit="emit('edit', $event)" @documents="emit('documents')" />
    <div class="product-visual-grid">
      <article class="product-visual-card">
        <header><h3>Technology readiness</h3><NcButton v-if="canEdit" :disabled="busy" variant="tertiary" size="small" @click="emit('assess', record)">Edit maturity</NcButton></header>
        <p><strong>{{ model.currentTrl ? `TRL ${model.currentTrl}` : 'Not assessed' }}</strong><span v-if="model.currentTrl"> · {{ trlLabel(model.currentTrl) }}</span><span v-if="model.targetTrl"> · Target TRL {{ model.targetTrl }}</span></p>
        <ol class="product-trl-diagram" aria-label="Technology readiness levels">
          <li v-for="level in TRL_LEVELS" :key="level.value" :class="{ reached: model.currentTrl !== null && level.value <= model.currentTrl, current: level.value === model.currentTrl, target: level.value === model.targetTrl }" :title="`TRL ${level.value}: ${level.label}${level.value === model.currentTrl ? ' · Current' : ''}${level.value === model.targetTrl ? ' · Target' : ''}`">
            <strong>{{ level.value }}</strong><span>{{ level.value === model.currentTrl ? 'Current' : level.value === model.targetTrl ? 'Target' : '' }}</span>
          </li>
        </ol>
        <p class="muted">Levels show the saved assessment; a target is a planned outcome.</p>
        <dl class="product-commercial-diagram"><dt>Commercial estimate</dt><dd>{{ model.commercial.amount !== null && model.commercial.currency ? money(model.commercial.amount, model.commercial.currency) : 'Not estimated' }}</dd><dt>Basis / period</dt><dd>{{ [model.commercial.basis, model.commercial.horizon].filter(Boolean).join(' · ') || 'Not specified' }}</dd><dt>Team revenue likelihood</dt><dd>{{ model.commercial.probability === null ? 'Not assessed' : `${model.commercial.probability}%` }}</dd></dl>
      </article>
      <article class="product-visual-card">
        <header><h3>Priority assessment</h3><NcButton v-if="canEdit" :disabled="busy" variant="tertiary" size="small" @click="emit('assess', record)">Edit assessment</NcButton></header>
        <p><strong class="product-visual-score">{{ scoreLabel }}<small>/100</small></strong> · {{ model.priority.answered }}/{{ model.priority.total }} answers</p>
        <p v-if="model.priority.score === null" class="muted">The range includes unanswered questions. Unknown answers remain unfilled.</p>
        <div class="product-rating-diagram">
          <div v-for="criterion in model.priority.contributions" :key="criterion.key" class="product-rating-row" :title="criterion.question">
            <span>{{ criterion.label }} <small>({{ criterion.weight }}% weight)</small></span>
            <meter v-if="criterion.rating !== null" :value="criterion.rating" min="0" max="5" :aria-label="`${criterion.label}: ${criterion.rating} out of 5`" /><span v-else class="product-rating-unknown" aria-label="Not assessed" />
            <strong>{{ criterion.rating === null ? 'Unknown' : `${criterion.rating}/5` }}</strong>
            <small v-if="criterion.rating !== null" class="product-rating-anchor">{{ criterion.options[criterion.rating] }}</small>
          </div>
        </div>
        <p v-for="blocker in model.blockers" :key="blocker" class="message error">{{ blocker }}</p>
      </article>
    </div>
    <ProductLinks :record="record" :groups="model.groups" :can-edit="canEdit" :busy="busy"
      @select="emit('select', $event)" @edit="emit('edit', $event)" />
  </section>
</template>

<style scoped>
.product-visuals { display:grid; gap:18px; margin-block:18px; }
.product-visual-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr)); gap:18px; }
.product-visual-card { padding:18px; border:1px solid var(--color-border); border-radius:12px; min-width:0; }
.product-visual-card header { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; }
.product-visual-card p { margin-block:12px; }.product-visual-card h3 { margin:0; }
.product-trl-diagram { display:grid; grid-template-columns:repeat(9,minmax(0,1fr)); list-style:none; gap:4px; padding:0; margin:16px 0; }
.product-trl-diagram li { display:grid; place-content:center; text-align:center; min-height:54px; border:1px solid var(--color-border); border-radius:6px; }
.product-trl-diagram .reached { background:var(--color-primary-element-light); }.product-trl-diagram .current { border:2px solid var(--color-primary-element); }
.product-trl-diagram .target { outline:2px dashed var(--color-primary-element); outline-offset:2px; }.product-trl-diagram span { font-size:10px; min-height:15px; }
.product-commercial-diagram { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:8px 12px; }.product-commercial-diagram dd { margin:0; font-weight:600; overflow-wrap:anywhere; }
.product-visual-score { font-size:28px; }.product-visual-score small { font-size:14px; }.product-rating-diagram { display:grid; gap:12px; }
.product-rating-row { display:grid; grid-template-columns:minmax(0,1fr) minmax(40px,1fr) max-content; align-items:center; gap:5px 10px; }.product-rating-row strong { white-space:nowrap; }.product-rating-row > span { overflow-wrap:anywhere; }.product-rating-row small { color:var(--color-text-maxcontrast); }.product-rating-row meter { width:100%; height:16px; }
.product-rating-unknown { height:10px; border:1px dashed var(--color-border-dark); border-radius:4px; }.product-rating-anchor { grid-column:1/-1; }
@media(max-width:600px) { .product-rating-row { grid-template-columns:minmax(0,1fr) minmax(36px,0.65fr) max-content; }.product-trl-diagram span { display:none; } }
</style>
