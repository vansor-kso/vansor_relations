<script setup>
import NcButton from '@nextcloud/vue/components/NcButton'
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import { dateLabel, DEFAULT_ROLES, isDone, isLocated, lastContact, money, overdue, references, roleColor, titleCase } from '../lib/model.js'
import { api } from '../lib/api.js'
import { duplicateGroups } from '../lib/data-quality.js'
import QualityQueues from './reports/QualityQueues.vue'
const props = defineProps({ records: Array, settings: Object, canExport: Boolean })
const emit = defineEmits(['directory', 'select', 'export', 'notify'])
const audit = ref([]); const auditLoading = ref(false); const auditLoaded = ref(false)
const organisations = computed(() => props.records.filter(r => r.kind === 'organization' && r.status !== 'archived'))
const tasks = computed(() => props.records.filter(r => r.kind === 'task' && r.status !== 'archived'))
const sites = computed(() => props.records.filter(r => isLocated(r) && r.status !== 'archived'))
const unlocated = computed(() => organisations.value.filter(org => !sites.value.some(s => s.data.organizationId === org.id)))
const stale = computed(() => organisations.value.filter(org => { const date = lastContact(org.id, props.records); return !date || Date.now() - new Date(date).getTime() > (props.settings?.staleDays || 60) * 86400000 }))
const noFollowup = computed(() => organisations.value.filter(org => !tasks.value.some(task => !isDone(task) && references(task).includes(org.id))))
const unverified = computed(() => organisations.value.filter(org => !org.data.verifiedAt))
const roleCounts = computed(() => [...new Set([...(props.settings?.roles || DEFAULT_ROLES), ...organisations.value.flatMap(r => r.roles || [])])].map(role => ({ role, count: organisations.value.filter(r => r.roles?.includes(role)).length })).filter(r => r.count).sort((a, b) => b.count - a.count))
const countries = computed(() => {
  const map = new Map()
  for (const site of sites.value) { const country = site.data.country || 'Unknown'; if (!map.has(country)) map.set(country, new Set()); map.get(country).add(site.data.organizationId || site.data.personId) }
  return [...map.entries()].map(([country, ids]) => ({ country, count: ids.size })).sort((a, b) => b.count - a.count)
})
const forecasts = computed(() => {
  const totals = {}
  for (const record of props.records.filter(r => r.kind === 'opportunity' && r.status !== 'archived')) {
    const currency = record.data.currency || 'EUR'; totals[currency] ||= { open: 0, weighted: 0, won: 0 }
    const amount = Number(record.data.amount) || 0
    if (record.data.stage === 'won') totals[currency].won += amount
    else if (record.data.stage !== 'lost') { totals[currency].open += amount; totals[currency].weighted += amount * (Number(record.data.probability) || 0) / 100 }
  }
  return totals
})
const duplicates = computed(() => duplicateGroups(props.records))
async function loadAudit() {
  auditLoading.value = true
  try { const result = await api('/audit?limit=100'); audit.value = result.items; auditLoaded.value = true }
  catch (e) { emit('notify', e.message, 'error') } finally { auditLoading.value = false }
}
</script>
<template>
  <section class="page-section reports-page">
    <header class="page-heading"><div><h1>Network health</h1><p>Find missing information, then open a record to put it right.</p></div><NcButton v-if="canExport" variant="tertiary" @click="emit('export', 'csv')"><template #icon><Icon name="download" :size="17" /></template>Export directory</NcButton></header>
    <section class="report-card report-action-queue" aria-labelledby="network-next-action">
      <h2 id="network-next-action">What needs attention?</h2>
      <p class="muted">Choose a check to see the organisations you can update.</p>
      <button class="quality-row" @click="emit('directory', 'unlocated')"><span><Icon name="pin" :size="19" /><strong>Add missing locations<small>Show these organisations on the map.</small></strong></span><b>{{ unlocated.length }}</b><Icon name="chevron" :size="17" /></button>
      <button class="quality-row" @click="emit('directory', 'stale')"><span><Icon name="history" :size="19" /><strong>Plan the next conversation<small>No completed contact in {{ settings?.staleDays || 60 }} days.</small></strong></span><b>{{ stale.length }}</b><Icon name="chevron" :size="17" /></button>
      <button class="quality-row" @click="emit('directory', 'no-followup')"><span><Icon name="tasks" :size="19" /><strong>Agree a next step<small>Organisations with no open follow-up.</small></strong></span><b>{{ noFollowup.length }}</b><Icon name="chevron" :size="17" /></button>
      <button class="quality-row" @click="emit('directory', 'unverified')"><span><Icon name="shield" :size="19" /><strong>Check the details<small>Add a source and verification date.</small></strong></span><b>{{ unverified.length }}</b><Icon name="chevron" :size="17" /></button>
    </section>

    <details class="report-disclosure"><summary>More data checks</summary><QualityQueues :records="records" @select="emit('select', $event)" /></details>
    <details class="report-disclosure"><summary>Possible duplicates <span class="count-pill">{{ duplicates.length }}</span></summary>
      <div class="report-disclosure-content">
        <p class="muted">Names, email addresses, registration IDs or website domains match within one record type. Open the records and review the evidence before changing them.</p>
        <div v-for="group in duplicates.slice(0, 30)" :key="group.key" class="duplicate-row"><span class="muted">{{ group.reason }}: {{ group.value }}</span><button v-for="record in group.records" :key="record.id" class="text-button" @click="emit('select', record.id)">{{ record.name }}</button></div>
        <p v-if="!duplicates.length" class="success-note"><Icon name="check" :size="17" />No exact duplicate signals among accessible active records.</p>
        <p v-if="duplicates.length > 30" class="page-footnote">Showing the first 30 groups.</p>
      </div>
    </details>
    <details class="report-disclosure"><summary>Coverage & totals</summary>
      <div class="report-disclosure-content">
        <div class="metric-grid"><article><span>Organisations</span><strong>{{ organisations.length }}</strong><small>Active organisations</small></article><article><span>Countries</span><strong>{{ countries.length }}</strong><small>{{ sites.length }} mapped locations</small></article><article><span>Open follow-ups</span><strong>{{ tasks.filter(t => !isDone(t)).length }}</strong><small>{{ tasks.filter(overdue).length }} overdue</small></article><article><span>Needs reconnection</span><strong>{{ stale.length }}</strong><small>No contact within {{ settings?.staleDays || 60 }} days</small></article></div>
        <div class="report-grid">
          <section class="report-card"><h2>Relationship mix</h2><p class="muted">An organisation can have several roles.</p><div v-for="row in roleCounts" :key="row.role" class="bar-row"><span><i :style="{ background: roleColor(row.role) }"></i>{{ row.role }}</span><div><i :style="{ width: `${row.count / Math.max(organisations.length, 1) * 100}%`, background: roleColor(row.role) }"></i></div><strong>{{ row.count }}</strong></div><p v-if="!roleCounts.length" class="muted">Add organisations to see the mix of your network.</p></section>
          <section class="report-card"><h2>Where your network lives</h2><div v-for="country in countries.slice(0, 9)" :key="country.country" class="country-row"><span>{{ country.country }}</span><div><i :style="{ width: `${country.count / Math.max(countries[0]?.count || 1, 1) * 100}%` }"></i></div><strong>{{ country.count }}</strong></div><p class="page-footnote">Unique stakeholders per country. An organisation with sites in two countries appears once in each.</p></section>
          <section class="report-card wide"><h2>Commercial outlook</h2><p class="muted">Open value, weighted value and won value, grouped by currency.</p><div v-if="Object.keys(forecasts).length" class="table-shell" tabindex="0" aria-label="Commercial outlook by currency"><table class="compact-table"><thead><tr><th>Currency</th><th>Open</th><th>Weighted</th><th>Won</th></tr></thead><tbody><tr v-for="(totals, currency) in forecasts" :key="currency"><td>{{ currency }}</td><td>{{ money(totals.open, currency) }}</td><td>{{ money(totals.weighted, currency) }}</td><td>{{ money(totals.won, currency) }}</td></tr></tbody></table></div><p v-else class="muted">Add your first opportunity to start tracking commercial value.</p><p class="page-footnote">Weighted value = amount × probability. This is a planning estimate, not recognised revenue.</p></section>
        </div>
      </div>
    </details>
    <details class="report-disclosure"><summary>Change history</summary>
      <div class="report-disclosure-content"><div class="section-line wrap"><p class="muted">Record changes you have permission to see.</p><NcButton variant="secondary" size="small" :disabled="auditLoading" @click="loadAudit"><template #icon><Icon name="refresh" :size="15" /></template>{{ auditLoading ? 'Loading…' : auditLoaded ? 'Refresh history' : 'Load history' }}</NcButton></div><div v-if="auditLoaded" class="audit-list"><div v-for="event in audit" :key="event.id" class="audit-row"><span class="audit-action">{{ titleCase(event.action) }}</span><button v-if="records.some(r => r.id === event.recordId)" class="text-button" @click="emit('select', event.recordId)">{{ event.recordName || 'Record' }}</button><span v-else>{{ event.recordName || 'Workspace' }}</span><span class="muted">{{ event.actorName || event.actorId }}</span><time>{{ dateLabel(event.createdAt) }}</time></div><p v-if="!audit.length" class="muted">No visible audit events yet.</p><p class="page-footnote">Showing the latest {{ audit.length }} events, up to 100.</p></div></div>
    </details>
  </section>
</template>
