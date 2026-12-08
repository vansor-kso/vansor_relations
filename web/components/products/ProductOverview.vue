<script setup>
import { computed } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { dateLabel, money, titleCase } from '../../lib/model.js'
import { productOverview } from '../../lib/products/overview.js'
import { commercialEstimate } from '../../lib/products/roadmap.js'
import '../../styles/products.css'

const props = defineProps({ items: { type: Array, default: () => [] }, category: { type: String, default: '' }, canEdit: Boolean, compact: Boolean })
const emit = defineEmits(['select', 'assess', 'compare'])
const summary = computed(() => productOverview(props.items))
const topProducts = computed(() => summary.value.topProducts.map(item => ({ ...item, commercial: commercialEstimate(item.record) })))
const ideas = computed(() => summary.value.ideas.slice(0, props.compact ? 2 : 3))
const attention = computed(() => [...new Map([...summary.value.blocked, ...summary.value.needsAssessment].map(item => [item.record.id, item])).values()].slice(0, 4))
const showProducts = computed(() => !props.category || props.category === 'product')
const showIdeas = computed(() => !props.category || props.category === 'idea')

/** An explicit amount keeps its currency and basis; missing estimates stay unknown. */
function amount(estimate) { return estimate.amount !== null && estimate.currency ? money(estimate.amount, estimate.currency) : 'Not estimated' }
function score(item) { return item.score === null ? `${item.lower}–${item.upper}` : item.score }
</script>

<template>
  <div class="product-overview" :class="{ compact }" aria-label="Products and ideas overview">
    <section v-if="showProducts" class="product-focus-section" aria-label="Top three products">
      <header class="product-section-heading"><div><h3>Top 3 products</h3><p>Highest priorities with a complete assessment and no recorded blocker.</p></div><NcButton v-if="!compact" variant="tertiary" size="small" @click="emit('compare', 'product')">Compare products</NcButton></header>
      <div v-if="topProducts.length" class="product-focus-grid">
        <article v-for="(item, index) in topProducts" :key="item.record.id" class="product-focus-card">
          <div class="product-focus-heading"><span class="product-rank" :aria-label="`Priority position ${index + 1}`">{{ index + 1 }}</span><div><button class="product-title" @click="emit('select', item.record.id)">{{ item.record.name }}</button><span class="product-focus-stage">{{ titleCase(item.record.data.stage || 'evaluating') }}</span></div><div class="product-focus-score"><strong>{{ item.score }}</strong><span>/100</span></div></div>
          <div class="product-focus-facts"><span><Icon name="layers" :size="16" />{{ item.record.data.trl ? `TRL ${item.record.data.trl}` : 'TRL not assessed' }}<template v-if="item.record.data.targetTrl"> · target {{ item.record.data.targetTrl }}</template></span><span v-if="item.record.data.dueAt"><Icon name="clock" :size="16" />{{ dateLabel(item.record.data.dueAt) }}</span></div>
          <div v-if="!compact" class="product-focus-value"><span>Commercial potential</span><strong>{{ amount(item.commercial) }}</strong><small>{{ [item.commercial.basis, item.commercial.horizon].filter(Boolean).join(' · ') || 'Add an amount basis and period' }}</small></div>
          <p class="product-focus-next"><span v-if="!compact">Next step</span>{{ item.record.data.decisionNotes || 'Agree the next step with the owner.' }}</p>
          <div v-if="!compact" class="product-focus-actions"><NcButton size="small" variant="secondary" @click="emit('select', item.record.id)">Open product</NcButton><NcButton v-if="canEdit" size="small" variant="tertiary" @click="emit('assess', item.record)">Review priority</NcButton></div>
        </article>
      </div>
      <div v-else class="product-focus-empty"><Icon name="target" :size="24" /><p>{{ summary.counts.products ? 'No product has a complete, unblocked assessment in this view yet.' : 'No products in this view yet.' }} Add or finish an assessment to build the shortlist.</p></div>
      <p v-if="topProducts.length && topProducts.length < 3" class="product-overview-note">{{ topProducts.length }} of 3 places filled. Other products need assessment, have a blocker, or are no longer active.</p>
    </section>

    <div class="product-overview-lower">
      <section v-if="showIdeas" class="product-ideas-section" aria-label="Ideas to evaluate">
        <header class="product-section-heading"><div><h3>Ideas to evaluate <span>{{ summary.counts.ideas }}</span></h3><p>Explore the next possibilities before committing to a product.</p></div><NcButton v-if="!compact" variant="tertiary" size="small" @click="emit('compare', 'idea')">Compare ideas</NcButton></header>
        <article v-for="item in ideas" :key="item.record.id" class="product-idea-row"><div><button class="product-title" @click="emit('select', item.record.id)">{{ item.record.name }}</button><small>{{ item.blockers.length ? item.blockers.join(' · ') : item.answered < item.total ? `${item.answered}/${item.total} answers · needs assessment` : 'Assessment complete' }}</small></div><span class="product-idea-score" :class="{ incomplete: item.score === null }">{{ score(item) }}<small>/100</small></span><NcButton v-if="canEdit && !compact" size="small" variant="tertiary" :aria-label="`Assess ${item.record.name}`" @click="emit('assess', item.record)">Assess</NcButton></article>
        <p v-if="!ideas.length" class="product-overview-note">{{ summary.counts.ideas ? 'No active ideas match this view.' : 'Capture ideas here. They stay separate from the products you have chosen to develop.' }}</p>
        <p v-if="ideas.length" class="product-overview-note">Highest scored active ideas first; a score range means answers are missing.</p>
      </section>

      <section v-if="!compact" class="product-preparation-section" aria-label="Product decisions to complete">
        <header class="product-section-heading"><div><h3>Before you decide</h3><p>{{ summary.counts.needsAssessment }} need assessment · {{ summary.counts.blocked }} have a blocker</p></div></header>
        <article v-for="item in attention" :key="item.record.id" class="product-preparation-row"><div><button class="product-title" @click="emit('select', item.record.id)">{{ item.record.name }}</button><small>{{ item.blockers.length ? item.blockers.join(' · ') : `${item.total - item.answered} priority answers missing` }}</small></div><NcButton v-if="canEdit" variant="tertiary" size="small" @click="emit('assess', item.record)">Review</NcButton></article>
        <p v-if="!attention.length" class="product-overview-note">No incomplete assessments or recorded blockers in the active items shown.</p>
        <NcButton v-if="attention.length" variant="tertiary" size="small" @click="emit('compare', category)">Open comparison</NcButton>
      </section>
    </div>
    <details v-if="!compact" class="product-stage-details"><summary>Portfolio stages</summary><div class="product-stage-counts"><div v-for="stage in summary.stages" :key="stage.id"><span>{{ titleCase(stage.id) }}</span><strong>{{ stage.count }}</strong></div></div><p>Counts follow the current search and filters. A priority score supports your decision; it is not a revenue forecast.</p></details>
  </div>
</template>
