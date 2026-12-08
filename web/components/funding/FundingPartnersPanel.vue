<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import FundingPartnerEditor from './FundingPartnerEditor.vue'
import { partnerCoverage, suggestPartnerCandidates } from '../../../shared/funding-partners.js'

const props = defineProps({ record: Object, records: { type: Array, default: () => [] }, canEdit: Boolean, busy: Boolean, save: Function })
const emit = defineEmits(['notify', 'select', 'create'])
const editing = ref(false); const session = ref(0)
const coverage = computed(() => partnerCoverage(props.record))
const assignments = computed(() => props.record.data.partnerAssignments || [])
const suggestions = computed(() => suggestPartnerCandidates(props.record, props.records).filter(candidate =>
  !coverage.value.needs.length || coverage.value.needs.some(({ need }) => !assignments.value.some(item => item.needId === need.id && item.stakeholderId === candidate.record.id))))
const active = computed(() => assignments.value.filter(item => item.status !== 'declined'))
const canWrite = computed(() => props.canEdit && typeof props.save === 'function')
function name(id) { return props.records.find(record => record.id === id)?.name || 'Unavailable stakeholder' }
function open() { session.value++; editing.value = true }
function saved() { editing.value = false; emit('notify', 'Partner requirements and plans saved.') }
watch(() => props.record.id, () => { editing.value = false })
</script>

<template>
  <section class="funding-partners-panel" aria-label="Funding partners">
    <header class="section-line"><div><h3>Partners</h3><p>{{ coverage.requiredCount ? `${coverage.coveredCount} of ${coverage.requiredCount} required ${coverage.requiredCount === 1 ? 'role' : 'roles'} covered` : 'Find the right team early' }}</p></div><NcButton v-if="canWrite" variant="secondary" size="small" :disabled="busy" @click="open"><template #icon><Icon name="users" :size="17" /></template>{{ active.length ? 'Plan partners' : 'Find partners' }}</NcButton><NcButton v-else-if="coverage.needs.length || assignments.length" variant="tertiary" size="small" @click="open">View partner plan</NcButton></header>
    <p v-if="record.data.partnerRequirements" class="partner-legacy preserve-lines">{{ record.data.partnerRequirements }}</p>
    <p v-if="!coverage.needs.length" class="muted">Add the roles, expertise and countries this call needs. Match them to people and organisations in your stakeholder directory.</p>
    <ul v-else class="partner-need-summary"><li v-for="item in coverage.needs" :key="item.need.id"><span><strong>{{ item.need.title }}</strong><small>{{ item.need.required ? 'Required' : 'Optional' }} · {{ item.confirmedCount }}/{{ item.need.minimumCount }} confirmed</small></span><span class="status-pill" :class="{ warning: !item.complete }">{{ item.complete ? 'Covered' : `${item.remaining} still needed` }}</span></li></ul>
    <div v-if="active.length" class="partner-team-summary"><button v-for="item in active.slice(0, 4)" :key="item.id" class="linked-record" @click="emit('select', item.stakeholderId)"><Icon name="users" :size="18" /><span><strong>{{ name(item.stakeholderId) }}</strong><small>{{ item.role || coverage.needs.find(row => row.need.id === item.needId)?.need.title }} · {{ item.status === 'confirmed' ? 'Confirmed' : item.status === 'shortlisted' ? 'Shortlisted' : 'Suggested' }}</small></span><Icon name="chevron" :size="15" /></button><p v-if="active.length > 4" class="muted">{{ active.length - 4 }} more in the partner plan.</p></div>
    <p v-if="suggestions.length && canWrite" class="partner-match-note"><Icon name="target" :size="15" />{{ suggestions.length }} stakeholder{{ suggestions.length === 1 ? '' : 's' }} share relevant tags. Review their fit before connecting.</p>
    <FundingPartnerEditor v-if="editing" :key="session" :record="record" :records="records" :busy="busy" :save="save" :read-only="!canWrite" @close="editing = false" @saved="saved" @select="emit('select', $event)" @create="(kind, related) => emit('create', kind, related)" />
  </section>
</template>

<style scoped>
.funding-partners-panel{padding:18px 0;border-bottom:1px solid var(--color-border)}.funding-partners-panel header{align-items:flex-start;gap:12px;flex-wrap:wrap}.funding-partners-panel h3{margin:0}.funding-partners-panel header p,.partner-legacy,.funding-partners-panel>.muted{margin:7px 0;font-size:13px;color:var(--color-text-maxcontrast)}.partner-need-summary{list-style:none;padding:0;margin:12px 0}.partner-need-summary li{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:9px 0;border-bottom:1px solid var(--color-border)}.partner-need-summary li>span:first-child{min-width:0;overflow-wrap:anywhere;display:flex;flex-direction:column;gap:4px}.partner-need-summary small{color:var(--color-text-maxcontrast)}.partner-need-summary .status-pill{flex-shrink:0}.partner-team-summary{margin-top:10px}.partner-match-note{display:flex;align-items:flex-start;gap:6px;color:var(--color-text-maxcontrast);font-size:13px;margin:12px 0 0}.partner-match-note svg{flex-shrink:0}
</style>
