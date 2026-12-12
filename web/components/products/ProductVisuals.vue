<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { productVisuals } from '../../lib/products/visuals.js'
import { TRL_LEVELS, trlLabel } from '../../lib/products/roadmap.js'
import { KIND_LABELS, money } from '../../lib/model.js'

const props = defineProps({ record: Object, records: { type: Array, default: () => [] }, rubric: Object, weights: Object, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['edit', 'assess', 'select'])
const selectedGroup = ref('funding'); const limit = ref(12)
const model = computed(() => productVisuals(props.record, props.records, props.rubric, props.weights))
const group = computed(() => model.value.groups.find(item => item.id === selectedGroup.value))
const scoreLabel = computed(() => model.value.priority.score ?? `${model.value.priority.lower}–${model.value.priority.upper}`)
watch([() => props.record.id, selectedGroup], () => { limit.value = 12 })
</script>

<template>
  <section class="product-visuals" aria-label="Product diagrams and assessment">
    <div class="product-visual-grid">
      <article class="product-visual-card">
        <header><h3>Technology readiness</h3><NcButton v-if="canEdit" :disabled="busy" variant="tertiary" size="small" @click="emit('assess', record)">Edit maturity</NcButton></header>
        <p><strong>{{ model.currentTrl ? `TRL ${model.currentTrl}` : 'Not assessed' }}</strong> · {{ trlLabel(model.currentTrl) }}<span v-if="model.targetTrl"> · Target TRL {{ model.targetTrl }}</span></p>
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
    <article class="product-visual-card product-connection-card">
      <header><h3>Connected funding, partners and work</h3><NcButton v-if="canEdit" :disabled="busy" variant="tertiary" size="small" @click="emit('edit', record)">Edit connections</NcButton></header>
      <div class="product-connection-diagram">
        <div class="product-connection-source">{{ record.name }}</div>
        <div class="product-connection-groups"><button v-for="item in model.groups" :key="item.id" :aria-pressed="selectedGroup === item.id" @click="selectedGroup = item.id"><strong>{{ item.records.length }}</strong><span>{{ item.label }}</span></button></div>
      </div>
      <p class="muted">Choose a group to open its explicitly linked records. A connection does not confirm funding or a partner commitment.</p>
      <ul v-if="group?.records.length" class="product-connected-list" :aria-label="group.label"><li v-for="item in group.records.slice(0, limit)" :key="item.id"><button class="text-button" @click="emit('select', item.id)">{{ item.name }}</button><span>{{ KIND_LABELS[item.kind] }}</span></li></ul>
      <p v-else>No accessible records are linked in this group yet.</p>
      <NcButton v-if="group?.records.length > limit" variant="tertiary" size="small" @click="limit += 20">Show more ({{ group.records.length - limit }} remaining)</NcButton>
    </article>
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
.product-rating-row { display:grid; grid-template-columns:minmax(110px,1fr) minmax(70px,1fr) 64px; align-items:center; gap:5px 10px; }.product-rating-row > span { overflow-wrap:anywhere; }.product-rating-row small { color:var(--color-text-maxcontrast); }.product-rating-row meter { width:100%; height:16px; }
.product-rating-unknown { height:10px; border:1px dashed var(--color-border-dark); border-radius:4px; }.product-rating-anchor { grid-column:1/-1; }
.product-connection-source { width:fit-content; max-width:80%; margin:12px auto 24px; padding:12px 24px; border-radius:8px; border:2px solid var(--color-primary-element); text-align:center; font-weight:600; position:relative; overflow-wrap:anywhere; }
.product-connection-source::after { content:''; position:absolute; width:2px; height:24px; background:var(--color-border-dark); bottom:-26px; left:50%; }
.product-connection-groups { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; border-top:2px solid var(--color-border-dark); padding-top:16px; }
.product-connection-groups button { position:relative; display:grid; gap:6px; padding:12px; border:1px solid var(--color-border); border-radius:8px; background:var(--color-main-background); color:var(--color-main-text); }
.product-connection-groups button::before { content:''; position:absolute; top:-18px; left:50%; height:16px; width:2px; background:var(--color-border-dark); }.product-connection-groups button[aria-pressed=true] { border-color:var(--color-primary-element); background:var(--color-primary-element-light); }.product-connection-groups strong { font-size:24px; }
.product-connected-list { list-style:none; padding:0; }.product-connected-list li { display:flex; align-items:center; justify-content:space-between; gap:12px; border-bottom:1px solid var(--color-border); padding:10px 0; }.product-connected-list span { color:var(--color-text-maxcontrast); font-size:12px; }
@media(max-width:600px) { .product-connection-groups { grid-template-columns:repeat(2,minmax(0,1fr)); }.product-rating-row { grid-template-columns:minmax(80px,1fr) 75px 60px; }.product-trl-diagram span { font-size:8px; } }
</style>
