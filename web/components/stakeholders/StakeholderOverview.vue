<script setup>
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { buildOverview } from '../../lib/overview/model.js'
import { stakeholderCoverage } from '../../lib/stakeholders.js'
const props = defineProps({ records: { type: Array, default: () => [] }, entities: { type: Array, default: () => [] }, settings: Object, canEdit: Boolean })
const emit = defineEmits(['directory', 'create'])
const palette = ['#176b87', '#69a9bf', '#ae812e', '#687c90', '#b9c9d2', '#875d91']
const overview = computed(() => buildOverview(props.entities, { contextRecords: props.records, staleDays: props.settings?.staleDays || 60 }).stakeholders)
const highlighted = ref(null)
/** Link the interactive arc and its legend without changing the directory filters. */
function highlight(group, item) {
  highlighted.value = item ? { group: group.name, name: item.name, count: item.count } : null
}
function selected(group, item) {
  return highlighted.value?.group === group.name && highlighted.value.name === item.name
}
function share(group, item) {
  const total = group.rows.reduce((sum, row) => sum + row.count, 0)
  return total ? Math.round(item.count * 100 / total) + '%' : '—'
}
const active = computed(() => overview.value.records)
const coverage = computed(() => stakeholderCoverage(props.records))
function row(name, count, filter = null) { return { name, count, filter } }
const groups = computed(() => [
  { name: 'Stakeholder types', rows: [row('Organisations', overview.value.organisations.length, { addressBookKind: 'organization' }), row('People', overview.value.people.length, { addressBookKind: 'person' })] },
  { name: 'Geographic coverage', rows: [row('With coordinates', active.value.filter(r => coverage.value.sites.has(r.id)).length, { quality: 'located' }), row('Location to add', active.value.filter(r => !coverage.value.sites.has(r.id)).length, { quality: 'unlocated' })] },
  { name: 'Follow-up coverage', rows: [row('Open follow-up', active.value.length - overview.value.noFollowup.length, { quality: 'has-followup' }), row('No open follow-up', overview.value.noFollowup.length, { quality: 'no-followup' })] },
  { name: 'Relationship roles', note: 'One stakeholder can have several roles. Counts represent role assignments.', rows: overview.value.roleCounts.map(item => row(item.role, item.count, { role: item.role })) },
])
/** Empty groups stay visibly empty; labels accompany every color. */
function segments(rows) {
  const total = rows.reduce((sum, item) => sum + item.count, 0)
  if (!total) return []
  let position = 0
  return rows.map((item, index) => {
    const offset = position; const length = item.count / total * 100; position += length
    return { ...item, offset, length, color: palette[index % palette.length] }
  }).filter(item => item.length > 0)
}
</script>
<template>
  <section class="stakeholder-dashboard" aria-label="Stakeholder overview">
    <header><div><h2>Stakeholder overview</h2><p>{{ active.length }} accessible stakeholders · {{ overview.stale.length }} due for contact review</p></div><NcButton variant="secondary" @click="emit('directory', {})">Open address book</NcButton><NcButton v-if="canEdit" variant="primary" @click="emit('create', 'organization')">Add organisation</NcButton></header>
    <p class="chart-hint">Select a segment or a label to open the matching stakeholders in the address book.</p>
    <div class="stakeholder-charts">
      <article v-for="group in groups" :key="group.name">
        <h3>{{ group.name }}</h3>
        <div class="stakeholder-chart-body"><div class="stakeholder-ring"><svg viewBox="0 0 120 120" :aria-label="group.name" role="group"><circle cx="60" cy="60" r="45" fill="none" stroke="var(--color-border)" stroke-width="18" /><circle v-for="item in segments(group.rows)" :key="item.name" cx="60" cy="60" r="45" pathLength="100" fill="none" :stroke="item.color" stroke-width="18" :stroke-dasharray="`${item.length} ${100 - item.length}`" :stroke-dashoffset="-item.offset" transform="rotate(-90 60 60)"  :class="{ highlighted: selected(group, item) }"
          @mouseenter="highlight(group, item)" @mouseleave="highlight(group, null)"
          @focus="highlight(group, item)" @blur="highlight(group, null)"
          :role="item.filter ? 'button' : 'img'" :tabindex="item.filter ? 0 : undefined" :aria-label="`${item.name}: ${item.count}`" @click="item.filter && emit('directory', item.filter, item.name)" @keydown.enter="item.filter && emit('directory', item.filter, item.name)" @keydown.space.prevent="item.filter && emit('directory', item.filter, item.name)"><title>{{ item.name }}: {{ item.count }}</title></circle></svg><strong aria-hidden="true">{{ highlighted?.group === group.name ? highlighted.count : group.rows.reduce((sum, item) => sum + item.count, 0) }}</strong></div>
          <div class="stakeholder-chart-legend"><template v-for="(item, i) in group.rows" :key="item.name"><button v-if="item.filter" type="button" class="stakeholder-chart-row" :class="{ highlighted: selected(group, item) }"
            @mouseenter="highlight(group, item)" @mouseleave="highlight(group, null)"
            @focus="highlight(group, item)" @blur="highlight(group, null)" @click="emit('directory', item.filter, item.name)"><i :style="{ background: palette[i % palette.length] }" /> <span>{{ item.name }}</span><strong>{{ item.count }}</strong><small>{{ share(group, item) }}</small></button><div v-else class="stakeholder-chart-row"><i :style="{ background: palette[i % palette.length] }" /><span>{{ item.name }}</span><strong>{{ item.count }}</strong></div></template><p v-if="!group.rows.length">No records in this category.</p></div>
        </div><small v-if="group.note">{{ group.note }}</small>
      </article>
    </div>
  </section>
</template>
<style scoped>
.stakeholder-dashboard { padding: clamp(16px,3vw,32px); }
.stakeholder-dashboard > header { display:flex; flex-wrap:wrap; gap:12px; align-items:center; margin-bottom:20px; }.stakeholder-dashboard > header > div { flex: 1 1 280px; }.stakeholder-dashboard p,.stakeholder-dashboard small { color:var(--color-text-maxcontrast); }
.stakeholder-charts { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr)); gap:16px; }
.stakeholder-charts article { padding:18px; border:1px solid var(--color-border); border-radius:12px; min-width:0; }.stakeholder-charts h3 { margin-bottom:14px; }
.stakeholder-chart-body { display:flex; flex-wrap:wrap; align-items:center; gap:16px; }.stakeholder-ring { width:110px; height:110px; border-radius:50%; display:grid; place-items:center; flex-shrink:0; }.stakeholder-ring strong { background:var(--color-main-background); border-radius:50%; width:72px; height:72px; display:grid; place-items:center; font-size:19px; }.stakeholder-chart-legend { flex:1 1 150px; }.stakeholder-chart-row { width:100%; min-height:32px; display:flex; align-items:center; gap:7px; background:transparent; border:0; text-align:left; color:var(--color-main-text); }.stakeholder-chart-row i { width:10px;height:10px;border-radius:50%;flex-shrink:0; }.stakeholder-chart-row span { flex:1; overflow-wrap:anywhere; }.stakeholder-charts small { display:block; margin-top:10px; }
.stakeholder-ring { position:relative; }.stakeholder-ring svg { width:110px; height:110px; }.stakeholder-ring strong { position:absolute; width:64px; height:64px; pointer-events:none; }.stakeholder-ring circle[role=button] { cursor:pointer; }.stakeholder-ring circle[role=button]:focus-visible { stroke-width:24px; outline:none; }
.chart-hint { margin-bottom: 14px; }
.stakeholder-ring circle.highlighted { stroke-width: 24px; }
.stakeholder-chart-row.highlighted { background: var(--teal-wash); border-radius: 6px; }
.stakeholder-chart-row { padding: 5px 8px; cursor: pointer; white-space: normal; }
.stakeholder-chart-row small { margin: 0; min-width: 38px; text-align: end; font-variant-numeric: tabular-nums; }
.stakeholder-chart-legend { min-width: 0; }
</style>
