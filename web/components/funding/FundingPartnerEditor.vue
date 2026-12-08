<script setup>
import { computed, nextTick, reactive, ref } from 'vue'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import CommaListField from '../forms/CommaListField.vue'
import RecordPicker from '../forms/RecordPicker.vue'
import { normalizeFundingPartners, partnerCoverage, suggestPartnerCandidates } from '../../../shared/funding-partners.js'
import { dateLabel, safeUrl } from '../../lib/model.js'
import '../../styles/funding-partners.css'

const props = defineProps({ record: Object, records: { type: Array, default: () => [] }, save: Function, busy: Boolean, readOnly: Boolean })
const emit = defineEmits(['close', 'saved', 'select', 'create'])
// Every editor keeps its opening revision. A refresh cannot overwrite newer work silently.
const source = JSON.parse(JSON.stringify(props.record))
const draft = reactive({ partnerNeeds: structuredClone(source.data.partnerNeeds || []), partnerAssignments: structuredClone(source.data.partnerAssignments || []) })
const initial = JSON.stringify(draft)
const saving = ref(false); const error = ref(''); const confirmDiscard = ref(false)
const selectedNeed = ref(draft.partnerNeeds[0]?.id || '')
const search = ref(''); const browseAll = ref(false); const limit = ref(12)
const needsOpen = ref(!draft.partnerNeeds.length); const finderOpen = ref(!draft.partnerAssignments.length)
const openPlans = ref(new Set()); const formBody = ref(null)
const busyNow = computed(() => props.busy || saving.value)
const liveDraft = computed(() => ({ ...source, data: { ...source.data, ...draft } }))
const coverage = computed(() => partnerCoverage(liveDraft.value))
const stakeholders = computed(() => props.records.filter(record => ['organization', 'person'].includes(record.kind) && !record.deletedAt && !['archived', 'cancelled'].includes(record.status)))
const suggestionList = computed(() => suggestPartnerCandidates(liveDraft.value, props.records, selectedNeed.value || null))
const suggestions = computed(() => new Map(suggestionList.value.map(item => [item.record.id, item])))
const candidates = computed(() => {
  const query = search.value.toLocaleLowerCase().trim()
  const options = browseAll.value || query ? stakeholders.value : suggestionList.value.map(item => item.record)
  return options.filter(record => !query || [record.name, record.data.description, record.data.services, record.data.facilities,
    record.data.fundingExperience, record.data.collaborationInterests, record.data.capacityNotes, record.data.partnershipConstraints,
    record.data.jobTitle, record.data.industry, record.data.organizationType, record.data.partnershipFocus, record.data.valueProposition,
    ...(record.tags || []), ...(record.roles || []), ...(record.data.expertiseTags || []), ...(record.data.technologies || []),
    ...(record.data.sectors || []), ...(record.data.partnerRoles || []), ...(record.data.operatingCountries || [])].join(' ').toLocaleLowerCase().includes(query))
    .sort((a, b) => (suggestions.value.get(b.id)?.matchedTags.length || 0) - (suggestions.value.get(a.id)?.matchedTags.length || 0) || a.name.localeCompare(b.name))
})
const visibleCandidates = computed(() => candidates.value.slice(0, limit.value))
const statusNames = { suggested: 'Suggested · needs review', shortlisted: 'Shortlisted', confirmed: 'Confirmed by us', declined: 'Declined / ruled out' }
const profileFields = [
  ['services', 'Services & capabilities'], ['facilities', 'Facilities & assets'], ['fundingExperience', 'Funding experience'],
  ['capacityNotes', 'Capacity & availability'], ['collaborationInterests', 'Collaboration interests'],
  ['partnershipConstraints', 'Constraints'], ['capabilityEvidence', 'Evidence'],
]
function stakeholder(id) { return props.records.find(record => record.id === id) }
function needName(id) { return draft.partnerNeeds.find(need => need.id === id)?.title || 'Untitled role' }
function linked(candidateId) { return draft.partnerAssignments.find(item => item.stakeholderId === candidateId && item.needId === selectedNeed.value) }
function number(event, object, key) { object[key] = event.target.value === '' ? null : Number(event.target.value) }
function close() { if (busyNow.value) return; if (JSON.stringify(draft) !== initial) confirmDiscard.value = true; else emit('close') }
/** Roles are saved before any candidate can be treated as fulfilling a requirement. */
async function addNeed() {
  if (draft.partnerNeeds.length >= 50) return
  const id = crypto.randomUUID()
  draft.partnerNeeds.push({ id, title: '', description: '', tags: [], organizationTypes: [], countries: [], minimumCount: 1, required: true, sourceUrl: '' })
  selectedNeed.value = id; needsOpen.value = true
  await nextTick(); formBody.value?.querySelector(`[data-need-id="${id}"] input`)?.focus()
}
function removeNeed(id) {
  if (draft.partnerAssignments.some(item => item.needId === id)) { error.value = 'Remove or move this role’s partner assignments before removing the requirement.'; return }
  draft.partnerNeeds = draft.partnerNeeds.filter(need => need.id !== id)
  if (selectedNeed.value === id) selectedNeed.value = draft.partnerNeeds[0]?.id || ''
}
/** A shortlist is a proposal, never a commitment or an outreach action. */
function shortlist(record) {
  if (!selectedNeed.value || linked(record.id) || draft.partnerAssignments.length >= 200) return
  const candidate = suggestions.value.get(record.id)
  draft.partnerAssignments.push({ id: crypto.randomUUID(), needId: selectedNeed.value, stakeholderId: record.id,
    status: 'shortlisted', role: needName(selectedNeed.value), matchReason: candidate?.reasons.join('\n') || '', evidence: '',
    workPlan: '', deliverables: '', budgetAmount: null, currency: source.data.currency || '', effortDays: null, taskIds: [], notes: '' })
}
function togglePlan(id) { const result = new Set(openPlans.value); result.has(id) ? result.delete(id) : result.add(id); openPlans.value = result }
function removeAssignment(id) { draft.partnerAssignments = draft.partnerAssignments.filter(item => item.id !== id) }
/** Preserve complete record data and let the server enforce access and optimistic concurrency. */
async function submit(createTask = false) {
  if (props.readOnly || busyNow.value) return
  error.value = ''
  let normalized
  try { normalized = normalizeFundingPartners(draft) }
  catch (failure) { error.value = `${failure.field || 'Partner plan'}: ${failure.message}`; needsOpen.value = true; return }
  saving.value = true
  try {
    const saved = await props.save({ ...source, data: { ...source.data, ...normalized } })
    emit('saved', saved)
    if (createTask) emit('create', 'task', saved || source)
  } catch (failure) { error.value = failure.message + (failure.status === 409 ? ' Your draft is preserved. Close it and refresh to load the latest version.' : '') }
  finally { saving.value = false }
}
</script>

<template>
  <NcDialog :open="true" name="Build the partner team" :no-close="busyNow" :close-on-click-outside="false" size="large" class="vansor-dialog funding-partner-dialog" @update:open="!$event && close()">
    <form class="vansor-ui record-form funding-partner-editor" novalidate @submit.prevent="submit()">
      <div ref="formBody" class="modal-body">
        <p class="partner-parent">{{ source.name }}</p>
        <p class="partner-intro">Describe what the call needs, shortlist stakeholders, then agree who does what.</p>
        <div v-if="error" class="message error" role="alert">{{ error }}</div>
        <fieldset :disabled="busyNow || readOnly">
          <section class="partner-step">
            <header><div><h3>1. What partners do we need?</h3><p>{{ coverage.requiredCount ? `${coverage.coveredCount} of ${coverage.requiredCount} required ${coverage.requiredCount === 1 ? 'role has' : 'roles have'} enough confirmed partners.` : 'Start with the capabilities or roles required by the programme.' }}</p></div><NcButton v-if="!readOnly" variant="secondary" size="small" :disabled="busyNow || draft.partnerNeeds.length >= 50" @click="addNeed"><template #icon><Icon name="plus" :size="16" /></template>Add partner need</NcButton></header>
            <p v-if="source.data.partnerRequirements" class="partner-call-note preserve-lines">{{ source.data.partnerRequirements }}</p>
            <details v-if="draft.partnerNeeds.length" :open="needsOpen" class="partner-disclosure" @toggle="needsOpen = $event.target.open"><summary>{{ needsOpen ? 'Partner requirements' : `${draft.partnerNeeds.length} partner roles · edit requirements` }}</summary>
              <article v-for="(need, index) in draft.partnerNeeds" :key="need.id" class="partner-need-card" :data-need-id="need.id">
                <div class="partner-row-heading"><strong>Role {{ index + 1 }}</strong><NcButton v-if="!readOnly" variant="tertiary" size="small" :disabled="busyNow || draft.partnerAssignments.some(item => item.needId === need.id)" :aria-label="`Remove partner need ${need.title || index + 1}`" @click="removeNeed(need.id)"><template #icon><Icon name="trash" :size="16" /></template>Remove</NcButton></div>
                <label class="field field-control"><span>Role / capability needed *</span><input v-model="need.title" maxlength="180" placeholder="For example, product trial participant" /></label>
                <CommaListField v-model="need.tags" label="Relevant tags" placeholder="Research, validation, manufacturing…" help="These tags and the funding record’s tags suggest matching stakeholders." />
                <div class="partner-need-basics"><label class="field field-control"><span>How many?</span><input v-model.number="need.minimumCount" type="number" min="1" max="100" step="1" /></label><label class="checkbox-label"><input v-model="need.required" type="checkbox" />Required by this call</label></div>
                <details class="partner-optional"><summary>Requirements, countries & source</summary>
                  <label class="field field-control"><span>What should they bring?</span><textarea v-model="need.description" rows="3" maxlength="4000" placeholder="Expertise, equipment, test access, customer commitment…" /></label>
                  <div class="field-grid"><CommaListField v-model="need.organizationTypes" label="Organisation types" placeholder="University, Company…" /><CommaListField v-model="need.countries" label="Required countries / regions" placeholder="Denmark, Sweden…" /></div>
                  <label class="field field-control"><span>Official requirement source</span><input v-model="need.sourceUrl" type="url" maxlength="2048" placeholder="https://…" /></label>
                  <small>Country and organisation requirements are recorded for review; shared tags do not establish eligibility.</small>
                </details>
              </article>
            </details>
          </section>

          <section v-if="!readOnly" class="partner-step">
            <header><div><h3>2. Find partners in our stakeholders</h3><p>Suggestions use shared tags. Search the full directory when a match needs more context.</p></div><NcButton variant="tertiary" size="small" :aria-expanded="finderOpen" @click="finderOpen = !finderOpen">{{ finderOpen ? 'Hide directory' : 'Find partners' }}</NcButton></header>
            <div v-if="finderOpen" class="partner-finder">
              <div class="field-grid"><label class="field field-control"><span>Find a partner for</span><select v-model="selectedNeed" aria-label="Find a partner for" @change="limit = 12"><option value="">Choose a partner role</option><option v-for="need in draft.partnerNeeds" :key="need.id" :value="need.id">{{ need.title || 'Untitled role' }}</option></select></label><label class="field field-control"><span>Search stakeholders & capabilities</span><input v-model="search" type="search" placeholder="Name, skill, country, experience…" @input="limit = 12" /></label></div>
              <p v-if="!draft.partnerNeeds.length" class="partner-action-hint">Add a partner need above before connecting a stakeholder.</p>
              <div class="partner-finder-options"><label class="checkbox-label"><input v-model="browseAll" type="checkbox" @change="limit = 12" />Browse all stakeholders</label><span role="status">{{ candidates.length }} {{ search || browseAll ? (candidates.length === 1 ? 'result' : 'results') : (candidates.length === 1 ? 'tag match' : 'tag matches') }}</span></div>
              <p v-if="!candidates.length" class="partner-empty">{{ search ? 'No matching stakeholders. Try a broader name or capability.' : 'No shared tags yet. Browse all stakeholders, or add relevant tags to the requirement.' }}</p>
              <div class="partner-candidate-grid">
                <article v-for="candidate in visibleCandidates" :key="candidate.id" class="partner-candidate">
                  <header><div><h4>{{ candidate.name }}</h4><small>{{ candidate.kind === 'organization' ? candidate.data.organizationType || 'Organisation' : candidate.data.jobTitle || 'Person' }}</small></div><span v-if="candidate.data.doNotContact" class="partner-no-contact">Do not contact</span></header>
                  <div v-if="suggestions.get(candidate.id)?.matchedTags.length" class="tag-list"><span v-for="tag in suggestions.get(candidate.id).matchedTags" :key="tag">{{ tag }}</span></div>
                  <p class="partner-match-reason">{{ suggestions.get(candidate.id)?.reasons.join(' · ') || 'No shared tags. Review this stakeholder’s capabilities and evidence.' }}</p>
                  <details class="partner-profile-preview"><summary>Capabilities & context</summary>
                    <p v-if="candidate.data.description" class="preserve-lines">{{ candidate.data.description }}</p>
                    <dl><template v-for="[key, label] in [['expertiseTags', 'Expertise'], ['technologies', 'Technologies'], ['sectors', 'Sectors'], ['operatingCountries', 'Countries'], ['partnerRoles', 'Preferred roles']]" :key="key"><template v-if="candidate.data[key]?.length"><dt>{{ label }}</dt><dd>{{ candidate.data[key].join(', ') }}</dd></template></template><template v-for="[key, label] in profileFields" :key="key"><template v-if="candidate.data[key]"><dt>{{ label }}</dt><dd class="preserve-lines">{{ candidate.data[key] }}</dd></template></template></dl>
                    <p v-if="candidate.data.capabilityVerifiedAt" class="muted">Profile checked {{ dateLabel(candidate.data.capabilityVerifiedAt) }}</p>
                    <p v-if="!candidate.data.description && !profileFields.some(([key]) => candidate.data[key]) && !candidate.data.expertiseTags?.length" class="muted">Capability details have not been added yet.</p>
                    <a v-if="safeUrl(candidate.data.website)" :href="safeUrl(candidate.data.website)" target="_blank" rel="noopener noreferrer">Open website</a>
                  </details>
                  <NcButton variant="secondary" size="small" :disabled="busyNow || !selectedNeed || !!linked(candidate.id) || draft.partnerAssignments.length >= 200" @click="shortlist(candidate)">{{ linked(candidate.id) ? statusNames[linked(candidate.id).status] : 'Add to shortlist' }}</NcButton>
                </article>
              </div>
              <NcButton v-if="candidates.length > limit" variant="tertiary" size="small" @click="limit += 12">Show more stakeholders ({{ candidates.length - limit }} remaining)</NcButton>
            </div>
          </section>

          <section class="partner-step">
            <header><div><h3>3. Agree the responsibilities</h3><p>{{ draft.partnerAssignments.length ? 'Keep proposed work separate from a confirmed commitment.' : 'Your shortlist and partner plans will appear here.' }}</p></div><span class="count-pill">{{ draft.partnerAssignments.length }}</span></header>
            <article v-for="assignment in draft.partnerAssignments" :key="assignment.id" class="partner-assignment">
              <header><div><h4>{{ stakeholder(assignment.stakeholderId)?.name || 'Unavailable stakeholder' }}</h4><p>{{ needName(assignment.needId) }}</p></div><NcButton v-if="!readOnly" variant="tertiary" size="small" :disabled="busyNow" :aria-label="`Remove ${stakeholder(assignment.stakeholderId)?.name || 'stakeholder'} from this role`" @click="removeAssignment(assignment.id)"><template #icon><Icon name="trash" :size="16" /></template>Remove</NcButton></header>
              <p v-if="stakeholder(assignment.stakeholderId)?.data.doNotContact" class="partner-no-contact">Do not contact. Respect the stakeholder’s contact preferences.</p>
              <div class="field-grid"><label class="field field-control"><span>Partner status</span><select v-model="assignment.status" :aria-label="`Partner status for ${stakeholder(assignment.stakeholderId)?.name || 'unavailable stakeholder'}`"><option v-for="(label, value) in statusNames" :key="value" :value="value">{{ label }}</option></select></label><label class="field field-control"><span>Role in the team</span><input v-model="assignment.role" maxlength="180" /></label></div>
              <label v-if="assignment.status === 'confirmed'" class="field field-control"><span>Evidence of agreement</span><textarea v-model="assignment.evidence" rows="2" maxlength="8000" placeholder="Who confirmed, when, and the supporting document or message reference" /><small>A person confirms this status. A tag match or saved plan is not agreement.</small></label>
              <details class="partner-disclosure" :open="openPlans.has(assignment.id)" @toggle="$event.target.open !== openPlans.has(assignment.id) && togglePlan(assignment.id)"><summary>Responsibilities, work plan & evidence{{ assignment.workPlan || assignment.taskIds?.length ? ' · added' : '' }}</summary>
                <label class="field field-control"><span>Why this partner fits</span><textarea v-model="assignment.matchReason" rows="2" maxlength="8000" placeholder="Which requirements they cover, with reasons and gaps" /></label>
                <label class="field field-control"><span>Who will do what?</span><textarea v-model="assignment.workPlan" rows="5" maxlength="8000" placeholder="Work packages, responsible people, handoffs, dependencies and the decisions still needed…" /></label>
                <label class="field field-control"><span>Deliverables & acceptance checks</span><textarea v-model="assignment.deliverables" rows="3" maxlength="8000" placeholder="Expected outputs and how the team will verify them" /></label>
                <RecordPicker v-model="assignment.taskIds" :records="records" :kinds="['task']" :multiple="true" label="Connected delivery tasks" :disabled="busyNow" />
                <p class="partner-field-hint">Link real tasks for owners and dates. Their deadlines stay in Work, Gantt, Calendar and Deck according to the configured connections.</p>
                <details class="partner-optional"><summary>Budget, effort & additional evidence</summary>
                  <div class="field-grid"><label class="field field-control"><span>Proposed partner budget</span><input :value="assignment.budgetAmount" type="number" min="0" max="1000000000000" step="any" @input="number($event, assignment, 'budgetAmount')" /></label><label class="field field-control"><span>Currency</span><input v-model="assignment.currency" maxlength="3" placeholder="EUR" @input="assignment.currency = assignment.currency.toUpperCase()" /></label><label class="field field-control"><span>Estimated person-days</span><input :value="assignment.effortDays" type="number" min="0" max="100000" step="any" @input="number($event, assignment, 'effortDays')" /></label></div>
                  <label v-if="assignment.status !== 'confirmed'" class="field field-control"><span>Evidence & verification</span><textarea v-model="assignment.evidence" rows="3" maxlength="8000" placeholder="Source links, previous projects, checks, unknowns…" /></label>
                  <label class="field field-control"><span>Planning notes</span><textarea v-model="assignment.notes" rows="3" maxlength="8000" /></label>
                  <p class="partner-field-hint">Partner budgets are planning estimates; they do not change funding applied for, awards or money received.</p>
                </details>
              </details>
            </article>
            <div v-if="draft.partnerAssignments.length && !readOnly" class="partner-task-action"><NcButton variant="secondary" size="small" :disabled="busyNow" @click="submit(true)"><template #icon><Icon name="plus" :size="16" /></template>Save plan & add a task</NcButton><p class="partner-field-hint">Save this plan, then create a task linked to this funding. Set its owner and deadline, and return here to connect it to the relevant partner.</p></div>
          </section>
        </fieldset>
        <p class="partner-human-outreach"><Icon name="shield" :size="18" />Agents may research partners and prepare outreach drafts. Only a human sends email. This screen does not send messages or invitations.</p>
      </div>
      <footer class="modal-footer"><span class="muted">{{ coverage.missingCount ? `${coverage.missingCount} required ${coverage.missingCount === 1 ? 'role still needs' : 'roles still need'} confirmed partners` : 'Review eligibility and commitment before submission' }}</span><div><NcButton variant="secondary" type="button" :disabled="busyNow" @click="close">{{ readOnly ? 'Close' : 'Cancel' }}</NcButton><NcButton v-if="!readOnly" variant="primary" type="submit" :disabled="busyNow">{{ saving ? 'Saving…' : 'Save partner plan' }}</NcButton></div></footer>
    </form>
  </NcDialog>
  <NcDialog v-if="confirmDiscard" :open="true" name="Discard partner plan changes?" class="vansor-dialog" @update:open="confirmDiscard = false"><p>Your changes have not been saved.</p><template #actions><NcButton variant="secondary" @click="confirmDiscard = false">Keep editing</NcButton><NcButton variant="error" @click="emit('close')">Discard changes</NcButton></template></NcDialog>
</template>
