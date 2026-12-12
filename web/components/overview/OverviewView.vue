<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import OverviewPager from './OverviewPager.vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import Icon from '../Icon.vue'
import FundingFinancialSummary from '../funding/FundingFinancialSummary.vue'
import DocumentsOverview from './DocumentsOverview.vue'
import ProductOverview from '../products/ProductOverview.vue'
import StakeholderMarker from '../map/StakeholderMarker.vue'
import { productOverview } from '../../lib/products/overview.js'
import { DATE_TODAY, dateLabel, references, titleCase } from '../../lib/model.js'
import { isOpenFollowup } from '../../lib/stakeholders.js'
import { buildOverview } from '../../lib/overview/model.js'
import '../../styles/overview.css'

const props = defineProps({ records: { type: Array, default: () => [] }, allRecords: { type: Array, default: () => [] }, settings: Object, user: Object, canEdit: Boolean, search: String })
const emit = defineEmits(['navigate', 'funding', 'directory', 'select', 'create', 'assess'])
const scope = ref('everyone'); const horizon = ref(30); const agenda = ref('upcoming'); const today = ref(DATE_TODAY())
const detailsOpen = ref(false)
let dateTimer
const overview = computed(() => buildOverview(props.records, { contextRecords: props.allRecords, today: today.value, horizonDays: horizon.value, ownerId: scope.value === 'mine' ? props.user?.id : '', staleDays: props.settings?.staleDays || 60, weights: props.settings?.priorityWeights, productPriorityRubric: props.settings?.productPriorityRubric }))
const visibleRecords = computed(() => props.allRecords.filter(record => !record.deletedAt && !['archived', 'cancelled'].includes(record.status)))
const byId = computed(() => new Map(visibleRecords.value.map(record => [record.id, record])))
const followups = computed(() => {
  const result = new Map()
  for (const record of visibleRecords.value.filter(isOpenFollowup).sort((a, b) => (a.data.dueAt || '9999').localeCompare(b.data.dueAt || '9999'))) {
    for (const id of references(record)) if (!result.has(id)) result.set(id, record)
  }
  return result
})
const dates = computed(() => overview.value.deadlines[agenda.value] || [])
const actionPage = ref(1); const datePage = ref(1)
const actions = computed(() => overview.value.attentionAll || overview.value.attention)
const actionRows = computed(() => actions.value.slice((actionPage.value - 1) * 6, actionPage.value * 6))
const dateRows = computed(() => dates.value.slice((datePage.value - 1) * 4, datePage.value * 4))
watch([scope, horizon, () => props.search], () => { actionPage.value = 1; datePage.value = 1 })
watch(agenda, () => { datePage.value = 1 })
watch(() => actions.value.length, count => { actionPage.value = Math.min(actionPage.value, Math.max(1, Math.ceil(count / 6))) })
watch(() => dates.value.length, count => { datePage.value = Math.min(datePage.value, Math.max(1, Math.ceil(count / 4))) })
const stakeholders = computed(() => {
  const unique = new Map([...overview.value.stakeholders.stale, ...overview.value.stakeholders.noFollowup].map(record => [record.id, record]))
  return [...unique.values()].filter(record => !record.data?.doNotContact).sort((a, b) => ({ critical: 0, high: 1, normal: 2, low: 3 }[a.priority] ?? 2) - ({ critical: 0, high: 1, normal: 2, low: 3 }[b.priority] ?? 2) || a.name.localeCompare(b.name)).slice(0, 4)
})
const productAssessmentCount = computed(() => productOverview(overview.value.products.ranked).counts.needsAssessment)
const productTypeSummary = computed(() => ['product', 'idea', 'theme'].map(type => ({ type, count: overview.value.products.records.filter(record => record.data?.initiativeType === type).length })).filter(item => item.count).map(item => `${item.count} ${item.type}${item.count === 1 ? '' : 's'}`).join(' · '))
const hasContent = computed(() => overview.value.funding.total + overview.value.products.total + overview.value.stakeholders.total + overview.value.deadlines.all.length + overview.value.funding.applications.counts.applications + overview.value.funding.applications.counts.legacyUntracked > 0 || overview.value.records.some(record => record.data?.documentChecklist?.length))
const agendaTabs = computed(() => [{ id: 'upcoming', label: 'Upcoming', count: overview.value.deadlines.upcoming.length }, { id: 'overdue', label: 'Past dates', count: overview.value.deadlines.overdue.length }, { id: 'estimates', label: 'Estimates', count: overview.value.deadlines.estimates.length }])
const kindNames = { task: 'Follow-up', funding: 'Funding', initiative: 'Product / idea', stakeholder: 'Stakeholder' }
const actionNames = { open: 'Open record', assess: 'Assess', followup: 'Plan follow-up' }
const kindIcons = { task: 'tasks', funding: 'globe', initiative: 'target', stakeholder: 'users' }

/** Use existing links only; link labels never imply a commercial relationship. */
function connections(record) {
  return references(record).map(id => byId.value.get(id)).filter(item => item && ['funding', 'initiative', 'person', 'organization'].includes(item.kind)).slice(0, 2)
}
/** Attention actions reuse the same editors and permissions as the source record. */
function act(item) {
  if (!props.canEdit || item.action === 'open') emit('select', item.recordId)
  else if (item.action === 'assess') emit('assess', item.record)
  else if (item.action === 'followup') emit('create', 'task', item.record)
}
function deadlineHint(item) { return item.days < 0 ? `${Math.abs(item.days)} days ago` : item.days === 0 ? 'Today' : item.days === 1 ? 'Tomorrow' : `In ${item.days} days` }
function owner(record) { return record.kind === 'task' ? record.data?.assigneeName || record.ownerName || 'Unassigned' : record.ownerName || 'Unassigned' }
function openFunding(filters = {}) { emit('funding', { ...filters, ownerId: scope.value === 'mine' ? props.user?.id || '' : '' }) }
function updateDate() { today.value = DATE_TODAY() }
onMounted(() => { dateTimer = setInterval(updateDate, 60000); window.addEventListener('focus', updateDate) })
onBeforeUnmount(() => { clearInterval(dateTimer); window.removeEventListener('focus', updateDate) })
</script>

<template>
  <section class="overview-page" aria-label="Workspace overview">
    <header class="overview-heading">
      <div><h2>What needs your attention?</h2><p>See your priorities, choose the next step, then open a section for details.</p></div>
      <NcActions v-if="canEdit" force-menu force-name variant="primary" menu-name="Add to workspace" aria-label="Add to workspace">
        <template #icon><Icon name="plus" /></template>
        <NcActionButton close-after-click @click="emit('create', 'funding')">Funding opportunity</NcActionButton>
        <NcActionButton close-after-click @click="emit('create', 'initiative')">Product or idea</NcActionButton>
        <NcActionButton close-after-click @click="emit('create', 'organization')">Organisation</NcActionButton>
        <NcActionButton close-after-click @click="emit('create', 'person')">Person</NcActionButton>
        <NcActionButton close-after-click @click="emit('create', 'task')">Follow-up</NcActionButton>
      </NcActions>
    </header>

    <form class="overview-controls" aria-label="Overview filters" @submit.prevent>
      <label for="overview-responsibility"><span>Responsibility</span><select id="overview-responsibility" v-model="scope"><option value="everyone">Everyone</option><option value="mine">My work</option></select></label>
      <label for="overview-period"><span>Upcoming period</span><select id="overview-period" v-model.number="horizon"><option :value="30">Next 30 days</option><option :value="90">Next 90 days</option><option :value="365">Next year</option></select></label>
      <span class="overview-date">{{ dateLabel(today) }}</span>
      <span v-if="search" class="overview-search-note" role="status">Matching “{{ search }}”</span>
    </form>

    <div class="overview-portfolios" aria-label="Portfolio summary">
      <article class="overview-portfolio funding">
        <div class="overview-card-label"><span class="overview-icon"><Icon name="globe" /></span><h3>Funding</h3></div>
        <div class="overview-total"><strong>{{ overview.funding.total }}</strong><span>{{ overview.funding.total === 1 ? 'opportunity' : 'opportunities' }} tracked</span></div>
        <p>{{ overview.funding.upcoming.length }} with a confirmed or scheduled date in the next {{ horizon }} days</p>
        <div class="overview-card-footer"><span>{{ overview.funding.unassessed.length }} {{ overview.funding.unassessed.length === 1 ? 'needs' : 'need' }} assessment</span><NcButton variant="tertiary" size="small" @click="openFunding()">View funding</NcButton></div>
      </article>
      <article class="overview-portfolio products">
        <div class="overview-card-label"><span class="overview-icon"><Icon name="target" /></span><h3>Products & ideas</h3></div>
        <div class="overview-total"><strong>{{ overview.products.total }}</strong><span>{{ overview.products.total === 1 ? 'item' : 'items' }} in your portfolio</span></div>
        <p>{{ productTypeSummary || 'Capture a product, an idea or a theme' }}</p>
        <div class="overview-card-footer"><span>{{ productAssessmentCount }} {{ productAssessmentCount === 1 ? 'needs' : 'need' }} assessment</span><NcButton variant="tertiary" size="small" @click="emit('navigate', 'products')">{{ scope === 'mine' ? 'All products' : 'View products' }}</NcButton></div>
      </article>
      <article class="overview-portfolio stakeholders">
        <div class="overview-card-label"><span class="overview-icon"><Icon name="users" /></span><h3>Stakeholders</h3></div>
        <div class="overview-total"><strong>{{ overview.stakeholders.total }}</strong><span>people and organisations</span></div>
        <p>{{ overview.stakeholders.organisations.length }} {{ overview.stakeholders.organisations.length === 1 ? 'organisation' : 'organisations' }} · {{ overview.stakeholders.people.length }} {{ overview.stakeholders.people.length === 1 ? 'person' : 'people' }}</p>
        <div class="overview-card-footer"><span>{{ overview.stakeholders.noFollowup.length }} without a follow-up</span><NcButton variant="tertiary" size="small" @click="emit('navigate', 'map')">{{ scope === 'mine' ? 'Full network' : 'View network' }}</NcButton></div>
      </article>
    </div>
    <p class="overview-scope-note">Portfolio counts cover all dates. {{ scope === 'mine' ? 'My work uses your record ownership and assigned follow-ups.' : 'Showing records you have access to.' }}</p>

    <div v-if="!hasContent" class="overview-empty">
      <Icon name="grid" :size="32" /><h3>{{ search || scope === 'mine' ? 'No matching work yet' : 'Start building your workspace' }}</h3>
      <p>{{ search || scope === 'mine' ? 'Change the search or responsibility filter to see more records.' : 'Add a funding opportunity, product idea or stakeholder. Your overview updates as you work.' }}</p>
    </div>

    <template v-else>
      <div class="overview-main-grid">
        <section class="overview-panel overview-attention" aria-labelledby="attention-heading">
          <header class="overview-panel-heading"><div><h3 id="attention-heading">Next actions</h3><p>A short list of practical next steps.</p></div><Icon name="tasks" /></header>
          <div v-if="!overview.attention.length" class="overview-panel-empty"><Icon name="check" /><p>No attention items in this view. Upcoming dates are shown alongside.</p></div>
          <article v-for="item in actionRows" :key="item.id" class="overview-attention-row">
            <span class="overview-row-icon" :class="item.kind"><Icon :name="kindIcons[item.kind] || 'tasks'" :size="18" /></span>
            <div class="overview-row-body"><span class="overview-item-type">{{ kindNames[item.kind] || titleCase(item.kind) }} · {{ owner(item.record) }}</span><button class="overview-record-name" @click="emit('select', item.recordId)">{{ item.record.name }}</button><p>{{ item.reason }}</p></div>
            <NcButton v-if="canEdit && item.action !== 'open'" variant="secondary" size="small" @click="act(item)">{{ actionNames[item.action] || 'Open record' }}</NcButton>
          </article>
          <OverviewPager v-model:page="actionPage" :total="actions.length" :size="6" label="Next actions" /><div class="overview-panel-links"><NcButton variant="tertiary" size="small" @click="emit('navigate', 'tasks')">Open work</NcButton></div>
        </section>

        <section class="overview-panel overview-agenda" aria-labelledby="agenda-heading">
          <header class="overview-panel-heading"><div><h3 id="agenda-heading">Coming up</h3><p>Funding, delivery and relationship dates.</p></div><NcButton variant="tertiary" size="small" @click="emit('navigate', 'deadlines')">All dates</NcButton></header>
          <label class="overview-agenda-filter"><span class="sr-only">Dates to show</span><select v-model="agenda" aria-label="Dates to show"><option v-for="tab in agendaTabs" :key="tab.id" :value="tab.id">{{ tab.label }} ({{ tab.count }})</option></select></label>
          <p v-if="agenda === 'estimates'" class="overview-agenda-note">Provisional and planned funding dates within your chosen period. Check the source before planning around them.</p>
          <p v-else-if="agenda === 'overdue'" class="overview-agenda-note">Incomplete records with dates before today. An expired funding cutoff may need closing or updating.</p>
          <div v-if="!dates.length" class="overview-panel-empty"><Icon name="clock" /><p>{{ agenda === 'overdue' ? 'No past dates need attention in this view.' : agenda === 'estimates' ? 'No estimated dates in this period.' : 'No upcoming dates in this period. Try a longer period or add a next review date.' }}</p></div>
          <article v-for="item in dateRows" :key="item.id" class="overview-deadline-row">
            <div class="overview-date-block" :class="{ overdue: item.days < 0 }"><strong>{{ dateLabel(item.date).split(' ').slice(0, 2).join(' ') }}</strong><span>{{ deadlineHint(item) }}</span></div>
            <div class="overview-row-body"><button class="overview-record-name" @click="emit('select', item.recordId)">{{ item.label }}</button><small>{{ titleCase(item.category) }} · {{ owner(item.record) }}<template v-if="item.certainty && item.certainty !== 'confirmed'"> · Estimate</template></small><div v-if="connections(item.record).length" class="overview-connections"><button v-for="linked in connections(item.record)" :key="linked.id" @click="emit('select', linked.id)"><Icon name="link" :size="12" />{{ linked.name }}</button></div></div>
          </article>
          <OverviewPager v-model:page="datePage" :total="dates.length" :size="4" label="Coming up" />
        </section>
      </div>

      <details class="overview-more-details" :open="detailsOpen" @toggle="detailsOpen = $event.target.open">
        <summary>More detail <span>Application finances, product priorities, documents and relationships</span></summary>
        <div v-if="detailsOpen" class="overview-expanded-details">
          <div class="overview-business-grid">
            <section class="overview-funding-finances" aria-label="Funding application finances">
              <header><div><h3>Funding applied for & received</h3><p>{{ overview.funding.applications.counts.submitted }} awaiting an answer · {{ overview.funding.applications.counts.awarded }} awarded</p></div><NcButton variant="tertiary" size="small" @click="emit('navigate', 'funding-overview')">Funding overview</NcButton></header>
              <FundingFinancialSummary :summary="overview.funding.applications" compact />
              <p v-if="overview.funding.applications.counts.legacyUntracked" class="funding-money-note">{{ overview.funding.applications.counts.legacyUntracked }} opportunities need application details before their amounts enter these totals.</p>
              <p class="overview-finance-scope">All application dates, including accessible archived opportunities.</p>
              <NcButton variant="tertiary" size="small" @click="emit('navigate', 'funding-applications')">View applications</NcButton>
            </section>
            <section class="overview-product-focus" aria-label="Product and idea priorities">
              <header><div><h3>Products & ideas</h3><p>{{ overview.products.total }} portfolio items · {{ productAssessmentCount }} {{ productAssessmentCount === 1 ? 'needs' : 'need' }} assessment</p></div><NcButton variant="tertiary" size="small" @click="emit('navigate', 'products')">Product overview</NcButton></header>
              <ProductOverview :items="overview.products.ranked" :can-edit="canEdit" compact @select="emit('select', $event)" @assess="emit('assess', $event)" />
            </section>
          </div>

          <DocumentsOverview :records="overview.records" @select="emit('select', $event)" />

          <div class="overview-detail-grid">
            <section class="overview-panel" aria-labelledby="pipeline-heading">
              <header class="overview-panel-heading"><div><h3 id="pipeline-heading">Funding pipeline</h3><p>From research to award.</p></div><Icon name="pipeline" /></header>
              <div class="overview-stages"><button v-for="stage in overview.funding.stages" :key="stage.id" :aria-label="`${stage.label}: ${stage.count} funding opportunities`" @click="openFunding({ stage: stage.id })"><span>{{ stage.label }}</span><span class="overview-stage-bar"><i :style="{ width: `${stage.count / Math.max(overview.funding.total, 1) * 100}%` }"></i></span><strong>{{ stage.count }}</strong></button></div>
              <div class="overview-panel-links"><NcButton variant="tertiary" size="small" @click="openFunding({ quickView: 'upcoming', horizon: String(horizon) })">Upcoming applications</NcButton><NcButton variant="tertiary" size="small" @click="emit('navigate', 'funding-priorities')">Review priorities</NcButton></div>
              <p class="overview-panel-note">{{ overview.funding.undated.length }} open opportunities have no dated application step to track. Amounts stay attached to each opportunity with their currency and conditions.</p>
            </section>

            <section class="overview-panel" aria-labelledby="stakeholder-heading">
              <header class="overview-panel-heading"><div><h3 id="stakeholder-heading">Keep relationships moving</h3><p>Reconnect or agree the next step.</p></div><Icon name="users" /></header>
              <div v-if="!stakeholders.length" class="overview-panel-empty"><Icon name="check" /><p>No relationship gaps in this view.</p></div>
              <article v-for="record in stakeholders" :key="record.id" class="overview-stakeholder-row"><StakeholderMarker :record="record" :size="32" /><div class="overview-row-body"><button class="overview-record-name" @click="emit('select', record.id)">{{ record.name }}</button><small>{{ overview.stakeholders.lastContact[record.id] ? `Last contact ${dateLabel(overview.stakeholders.lastContact[record.id])}` : 'No completed contact logged' }}</small><span>{{ (record.roles || []).slice(0, 2).join(' · ') || (record.kind === 'person' ? 'Person' : 'Organisation') }}</span><button v-if="followups.has(record.id)" class="text-button" @click="emit('select', followups.get(record.id).id)">Open planned follow-up</button></div><NcButton v-if="canEdit && !followups.has(record.id)" variant="tertiary" size="small" aria-label="Plan a follow-up" @click="emit('create', 'task', record)"><template #icon><Icon name="plus" :size="18" /></template></NcButton></article>
              <p class="overview-panel-note">{{ overview.stakeholders.stale.length }} without logged contact in {{ settings?.staleDays || 60 }} days · {{ overview.stakeholders.unassigned.length }} unassigned. Missing history does not measure relationship strength.</p>
              <div class="overview-panel-links"><NcButton variant="tertiary" size="small" @click="emit('navigate', 'reports')">Network health</NcButton></div>
            </section>
          </div>
        </div>
      </details>
    </template>
  </section>
</template>
