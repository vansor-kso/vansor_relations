<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import Icon from '../Icon.vue'
import ProductRoadmap from './ProductRoadmap.vue'
import ProductOverview from './ProductOverview.vue'
import ProductScoringSettings from './ProductScoringSettings.vue'
import { dateLabel, money, titleCase } from '../../lib/model.js'
import { productPortfolio, PRODUCT_STAGES } from '../../lib/products/model.js'
import { filterProductPortfolio, productOverview, sortProductPortfolio, PRODUCT_SORTS } from '../../lib/products/overview.js'
import { commercialEstimate, trlLabel } from '../../lib/products/roadmap.js'
import '../../styles/products.css'

const props = defineProps({ records: { type: Array, default: () => [] }, allRecords: { type: Array, default: () => [] }, weights: Object, rubric: Object, canManage: Boolean, canEdit: Boolean, busy: Boolean, selectedId: String })
const emit = defineEmits(['select', 'open-page', 'move-stage', 'assess', 'create', 'edit', 'import', 'rubric', 'notify'])
const view = ref('overview'); const category = ref(''); const stage = ref(''); const line = ref(''); const sort = ref('priority-desc')
const limit = ref(30); const showExplanation = ref(false); const showFilters = ref(false)
const categories = [{ id: '', label: 'All products and ideas' }, { id: 'product', label: 'Products' }, { id: 'idea', label: 'Ideas' }, { id: 'theme', label: 'Themes' }]
const portfolio = computed(() => productPortfolio(props.records, props.weights, props.allRecords, props.rubric))
const allPortfolio = computed(() => productPortfolio(props.allRecords, props.weights, props.allRecords, props.rubric))
const total = computed(() => allPortfolio.value.length)
const lines = computed(() => [...new Set(portfolio.value.map(item => item.record.data.productLine).filter(Boolean))].sort())
const items = computed(() => sortProductPortfolio(filterProductPortfolio(portfolio.value, { category: category.value, stage: stage.value, line: line.value }), sort.value))
// The roadmap owns the same stage selection, but needs every stage's cards/counts.
const roadmapRecords = computed(() => filterProductPortfolio(portfolio.value, { category: category.value, line: line.value }).map(item => item.record))
const summary = computed(() => productOverview(items.value))
const shown = computed(() => items.value.slice(0, limit.value).map(item => ({ ...item, commercial: commercialEstimate(item.record) })))
const activeFilters = computed(() => Boolean(category.value || stage.value || line.value))

/** Display currency and amount together while leaving unknown values explicit. */
function valueLabel(estimate) { return estimate.amount !== null && estimate.currency ? money(estimate.amount, estimate.currency) : 'Not estimated' }
function scoreLabel(item) { return item.score === null ? `${item.lower}–${item.upper}` : item.score }
function ratingLabel(value) { return Number.isInteger(value) && value >= 0 && value <= 5 ? `${value}/5` : 'Not rated' }
function clearFilters() { category.value = ''; stage.value = ''; line.value = '' }
/** Keep comparison drill-downs in this portfolio with the current search and other filters. */
function compare(type = '') { category.value = type; view.value = 'priorities'; sort.value = 'priority-desc' }
watch([category, stage, line, sort, () => props.records], () => { limit.value = 30 })
</script>

<template>
  <section class="products-page" aria-labelledby="products-heading">
    <header class="products-heading"><div><h2 id="products-heading">Products & ideas</h2><p>Choose what to build next, then put it on your roadmap.</p></div><div class="products-heading-actions"><NcButton v-if="canEdit" variant="primary" @click="emit('create', 'initiative')"><template #icon><Icon name="plus" /></template>Add product or idea</NcButton><NcActions v-if="canEdit" force-menu aria-label="More product actions" variant="tertiary"><NcActionButton close-after-click @click="emit('import')">Import CSV</NcActionButton></NcActions></div></header>
    <div class="products-view-bar">
      <nav class="products-view-switch" aria-label="Product views"><NcButton v-for="tab in [{ id: 'overview', label: 'Overview', icon: 'grid' }, { id: 'priorities', label: 'Priorities', icon: 'target' }, { id: 'roadmap', label: 'Roadmap', icon: 'chart' }]" :key="tab.id" :variant="view === tab.id ? 'primary' : 'tertiary'" :pressed="view === tab.id" @click="view = tab.id"><template #icon><Icon :name="tab.icon" /></template>{{ tab.label }}</NcButton></nav>
      <form class="products-primary-filters" aria-label="Filter products and ideas" @submit.prevent>
        <label><span>Show</span><select v-model="category" aria-label="Product type"><option v-for="option in categories" :key="option.id" :value="option.id">{{ option.label }}</option></select></label>
        <label v-if="view === 'priorities'"><span>Sort by</span><select v-model="sort" aria-label="Sort products and ideas"><option v-for="option in PRODUCT_SORTS" :key="option.id" :value="option.id">{{ option.label }}</option></select></label>
        <NcButton variant="tertiary" :aria-expanded="showFilters" aria-controls="product-extra-filters" @click="showFilters = !showFilters"><template #icon><Icon name="filter" /></template>{{ showFilters ? 'Fewer filters' : 'More filters' }}{{ stage || line ? ' · active' : '' }}</NcButton>
      </form>
    </div>
    <div v-if="showFilters" id="product-extra-filters" class="products-filter-panel"><label>Stage<select v-model="stage" aria-label="Product stage"><option value="">All stages</option><option v-for="value in PRODUCT_STAGES" :key="value" :value="value">{{ titleCase(value) }}</option></select></label><label>Product line<select v-model="line"><option value="">All product lines</option><option v-for="value in lines" :key="value" :value="value">{{ value }}</option></select></label><NcButton v-if="activeFilters" variant="tertiary" @click="clearFilters">Clear filters</NcButton></div>
    <div v-if="view === 'overview'" class="products-portfolio-summary" aria-label="Product portfolio summary"><div><strong>{{ summary.counts.products }}</strong><span>products</span></div><div><strong>{{ summary.counts.ideas }}</strong><span>ideas</span></div><div><strong>{{ summary.counts.inProgress }}</strong><span>in progress</span></div><div><strong>{{ summary.counts.needsAssessment }}</strong><span>need assessment</span></div></div>
    <div class="products-result-line"><p role="status">{{ items.length }} of {{ total }} items<span v-if="view === 'priorities' && items.length"> · {{ PRODUCT_SORTS.find(option => option.id === sort)?.label.toLowerCase() }} · inactive items last</span><span v-if="activeFilters"> · {{ [category && titleCase(category), stage && titleCase(stage), line].filter(Boolean).join(' / ') }}</span></p><div class="products-inline-actions"><NcButton v-if="activeFilters && !showFilters" variant="tertiary" size="small" @click="clearFilters">Clear filters</NcButton><NcButton v-if="view !== 'roadmap'" variant="tertiary" size="small" :pressed="showExplanation" @click="showExplanation = !showExplanation">How to compare</NcButton></div></div>
    <aside v-if="showExplanation && view !== 'roadmap'" class="products-explanation"><Icon name="target" :size="20" /><div><p><strong>Priority answers “should we do it?”</strong> Your team’s saved questions and weights form the score. A range means some active answers are still unknown. Blocked, parked and completed work is identified separately. Inspect or change the rubric under Advanced scoring settings.</p><p><strong>TRL answers “how mature is the technology?”</strong> Levels run from 1 (basic principles) to 9 (proven in operation). Commercial likelihood is your estimate, not the priority score. Compare money only when its basis, period and currency match.</p></div></aside>
    <ProductOverview v-if="view === 'overview'" :items="items" :category="category" :can-edit="canEdit" @select="emit('open-page', $event)" @assess="emit('assess', $event)" @compare="compare" />
    <ProductRoadmap v-else-if="view === 'roadmap' && roadmapRecords.length" v-model:stage="stage" :records="roadmapRecords" :can-edit="canEdit" :busy="busy" @move-stage="(record, stage) => emit('move-stage', record, stage)" @select="emit('open-page', $event)" @edit="record => emit('edit', record, 'dates')" />
    <template v-else-if="view === 'priorities' && items.length">
      <div class="product-comparison-wrap"><table class="product-comparison"><caption class="sr-only">Product priority comparison</caption><colgroup><col class="product-col-name" /><col class="product-col-trl" /><col class="product-col-value" /><col class="product-col-fit" /><col class="product-col-score" /><col class="product-col-action" /></colgroup><thead><tr><th scope="col">Product / idea</th><th scope="col">Technology</th><th scope="col">Commercial potential</th><th scope="col">Delivery & fit</th><th scope="col">Priority</th><th scope="col">Next step</th></tr></thead><tbody>
        <tr v-for="item in shown" :key="item.record.id" :class="{ selected: item.record.id === selectedId, inactive: item.inactive }">
          <td data-label="Product / idea"><button class="product-title" @click="emit('open-page', item.record.id)">{{ item.record.name }}</button><div class="product-labels"><span class="status-pill">{{ titleCase(item.record.data.stage || 'evaluating') }}</span><span>{{ titleCase(item.record.data.initiativeType) }}{{ item.record.data.productLine ? ` · ${item.record.data.productLine}` : '' }}</span></div><small v-if="item.record.data.offeringType || item.record.data.topic" class="product-context">{{ [item.record.data.offeringType && titleCase(item.record.data.offeringType), item.record.data.topic].filter(Boolean).join(' · ') }}</small><p v-if="item.blockers.length" class="product-row-blocker"><Icon name="alert" :size="15" />{{ item.blockers.join(' · ') }}</p></td>
          <td data-label="Technology"><strong>{{ item.record.data.trl ? `TRL ${item.record.data.trl}` : 'TRL not set' }}</strong><small>{{ trlLabel(item.record.data.trl) }}</small><span v-if="item.record.data.targetTrl" class="product-target">Target {{ item.record.data.targetTrl }}</span></td>
          <td data-label="Commercial potential"><strong>{{ valueLabel(item.commercial) }}</strong><small>{{ item.commercial.basis || 'Add an amount basis' }}</small><small v-if="item.commercial.horizon">{{ item.commercial.horizon }}</small><span v-if="item.commercial.probability !== null" class="product-likelihood">{{ item.commercial.probability }}% team estimate</span></td>
          <td data-label="Delivery & fit"><span class="product-rating"><span>Ease</span><strong>{{ ratingLabel(item.record.data.easeScore) }}</strong></span><span class="product-rating"><span>Fit</span><strong>{{ ratingLabel(item.record.data.fitScore) }}</strong></span><small>{{ Number.isFinite(item.record.data.effortDays) ? `${item.record.data.effortDays} person-days` : 'Effort not estimated' }}</small></td>
          <td data-label="Priority"><div class="product-score" :class="{ incomplete: item.score === null }" :aria-label="`Priority ${scoreLabel(item)} out of 100; ${item.answered} of ${item.total} questions answered`"><strong>{{ scoreLabel(item) }}<small>/100</small></strong><span>{{ item.answered }}/{{ item.total }} answered</span></div></td>
          <td data-label="Next step"><p class="product-next-action" :class="{ muted: !item.record.data.decisionNotes }">{{ item.record.data.decisionNotes || 'Choose a next action' }}</p><small v-if="item.record.data.dueAt">{{ dateLabel(item.record.data.dueAt) }}</small><NcButton v-if="canEdit" variant="tertiary" size="small" :aria-label="`Review priority for ${item.record.name}`" @click="emit('assess', item.record)">{{ item.answered < item.total ? 'Assess' : 'Review' }}</NcButton><NcButton variant="secondary" size="small" @click="emit('open-page', item.record.id)">Open full page</NcButton></td>
        </tr>
      </tbody></table></div>
      <div v-if="items.length > shown.length" class="products-load-more"><NcButton variant="secondary" @click="limit += 30">Show more ({{ items.length - shown.length }} remaining)</NcButton></div>
    </template>
    <div v-else class="products-empty"><Icon :name="total ? 'search' : 'layers'" :size="38" /><h3>{{ total ? 'No matching products or ideas' : 'Build your complete product portfolio' }}</h3><p>{{ total ? 'Try another filter or clear the search above.' : 'Add current products, future ideas and strategic themes. Start with a name and what it achieves; add readiness, commercial evidence and roadmap dates as you learn.' }}</p><NcButton v-if="activeFilters" variant="secondary" @click="clearFilters">Clear filters</NcButton><NcButton v-else-if="canEdit" variant="secondary" @click="emit('create', 'initiative')">{{ total ? 'Add product or idea' : 'Add your first product' }}</NcButton></div>
    <ProductScoringSettings v-if="view !== 'roadmap'" :rubric="rubric" :weights="weights" :can-manage="canManage" @saved="emit('rubric', $event)" @notify="emit('notify', $event)" />
  </section>
</template>
