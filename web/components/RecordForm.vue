<script setup>
import { computed, nextTick, reactive, ref } from 'vue'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import NcSelect from '@nextcloud/vue/components/NcSelect'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import Icon from './Icon.vue'
import RecordField from './forms/RecordField.vue'
import LocationPicker from './forms/LocationPicker.vue'
import FileField from './forms/FileField.vue'
import CustomDetails from './forms/CustomDetails.vue'
import StakeholderProfileFields from './forms/StakeholderProfileFields.vue'
import MilestonesEditor from './forms/MilestonesEditor.vue'
import FundingDeadlinesEditor from './forms/FundingDeadlinesEditor.vue'
import ScheduledDatesEditor from './forms/ScheduledDatesEditor.vue'
import MarkerAppearancePicker from './map/MarkerAppearancePicker.vue'
import TagEditor from './forms/TagEditor.vue'
import MailRulesForm from './integrations/MailRulesForm.vue'
import { fieldsFor } from '../lib/fields.js'
import { supportsScheduledDates } from '../lib/scheduled-dates.js'
import { DEFAULT_ROLES, KIND_LABELS, titleCase } from '../lib/model.js'
import { validateRecordDraft } from '../lib/recordValidation.js'

const props = defineProps({ record: Object, records: Array, members: Array, settings: Object, initialSection: String, busy: Boolean, save: Function, canManageAccess: { type: Boolean, default: true } })
const emit = defineEmits(['close', 'saved'])
const draft = reactive(JSON.parse(JSON.stringify(props.record)))
draft.data ||= {}; draft.data.customFields = !draft.data.customFields || Array.isArray(draft.data.customFields) ? {} : draft.data.customFields
draft.allowedUserIds ||= []; draft.roles ||= []; draft.tags ||= []
const initial = JSON.stringify(draft)
const error = ref(''); const problems = ref([])
const tagEditor = ref(null); const mailRulesForm = ref(null); const mailOpen = ref(false)
const attachmentBusy = ref(false)
const section = ref(['essentials', 'dates', 'details', 'connections', 'access'].includes(props.initialSection) && (props.initialSection !== 'dates' || supportsScheduledDates(draft.kind)) ? props.initialSection : 'essentials'); const confirmDiscard = ref(false); const addAnother = ref(false)
const sections = computed(() => [{ id: 'essentials', label: 'Essentials' }, ...(supportsScheduledDates(draft.kind) ? [{ id: 'dates', label: 'Dates & milestones' }] : [])])
const moreSections = [{ id: 'details', label: 'More details' }, { id: 'connections', label: 'Connections' }, { id: 'access', label: 'Ownership & access' }]
const moreSectionLabel = computed(() => moreSections.find(item => item.id === section.value)?.label || 'More options')
const optionalOpen = ref(false); const metadataOpen = ref(false)
const profileOpen = ref(false)
const fundingPhases = ref(null)
const markerPicker = ref(null)
const markerParent = computed(() => draft.kind === 'site' ? props.records.find(record => record.id === (draft.data.organizationId || draft.data.personId)) : null)
const fields = computed(() => fieldsFor(draft.kind).filter(field => !(draft.kind === 'funding' && draft.data.deadlines?.length && ['deadlineAt', 'deadlineStatus'].includes(field.key))))
const timingKeys = new Set(['deadlineAt', 'deadlineStatus', 'deadlineText', 'startAt', 'endAt', 'dueAt', 'expectedCloseAt', 'nextReviewAt', 'renewalAt', 'expiresAt', 'noticeDays', 'windowStartMonth', 'windowEndMonth'])
const dateFields = computed(() => supportsScheduledDates(draft.kind) ? fields.value.filter(field => timingKeys.has(field.key)) : [])
/** Keep the initial form short; required fields always remain in the main group. */
const primaryKeys = {
  organization: ['website', 'email', 'phone'],
  funding: ['fundingType', 'amountText', 'deadlineStatus', 'deadlineAt', 'sourceUrl', 'eligibilityStatus'],
  opportunity: ['organizationId', 'stage', 'amount', 'currency', 'expectedCloseAt', 'nextStep'],
  agreement: ['organizationId', 'agreementType', 'startAt', 'endAt'],
  initiative: ['initiativeType', 'stage', 'productLine', 'trl', 'dueAt'],
}
const essentialFields = computed(() => fields.value.filter(field => field.section === 'essentials' && !dateFields.value.includes(field)))
const mainFields = computed(() => essentialFields.value.filter(field => field.required || !primaryKeys[draft.kind] || primaryKeys[draft.kind].includes(field.key)))
const optionalFields = computed(() => essentialFields.value.filter(field => !mainFields.value.includes(field)))
const integrationKeys = new Set(['deckSource', 'calendarSource'])
const customFields = computed(() => (props.settings?.customFields || []).filter(field => !integrationKeys.has(field.key) && (!field.kinds?.length || field.kinds.includes(draft.kind))))
const requiredCustomFields = computed(() => customFields.value.filter(field => field.required))
const roles = computed(() => [...new Set([...(props.settings?.roles || DEFAULT_ROLES), ...draft.roles])])
const dirty = computed(() => JSON.stringify(draft) !== initial || tagEditor.value?.pending)
const statusOptions = computed(() => [...new Set([draft.status, ...(['task', 'feedback'].includes(draft.kind) ? ['open', 'in-progress', 'completed', 'archived'] : ['active', 'prospect', 'on-hold', 'inactive', 'archived'])])])
const duplicateNames = computed(() => props.records.filter(record => record.id !== draft.id && record.kind === draft.kind && record.name.toLocaleLowerCase().trim() === draft.name.toLocaleLowerCase().trim()).slice(0, 3))
const connectionFields = computed(() => fields.value.filter(field => field.section === 'connections'))
const hasDeadline = computed(() => ['task', 'project', 'agreement', 'document', 'opportunity', 'organization', 'person', 'funding', 'initiative'].includes(draft.kind))
/** All close routes protect unsaved edits; server activity cannot be interrupted. */
function requestClose() { if (props.busy || attachmentBusy.value) return; if (dirty.value) confirmDiscard.value = true; else emit('close') }
function selectedFile(file) { if (!draft.name.trim()) draft.name = file.name || 'Document' }
/** Resolve cross-field validation against the section where its field is rendered. */
function problemSection(problem) {
  if (supportsScheduledDates(draft.kind) && (['deadlines', 'milestones', 'scheduledDates'].includes(problem.field) || dateFields.value.some(field => field.key === problem.field))) return 'dates'
  if (problem.section === 'partner-profile') return 'details'
  if (problem.section === 'appearance') return 'essentials'
  if (problem.section === 'mail') return 'connections'
  if (problem.section === 'applications') return 'details'
  const field = fields.value.find(field => field.key === problem.field)
  if (problem.section === 'essentials' && field) return field.section
  if (requiredCustomFields.value.some(field => field.key === problem.field) || (draft.kind === 'feedback' && problem.field === 'description')) return 'essentials'
  return problem.section
}
/** Validation links reveal collapsed fields, including nested application phases. */
async function revealProblem(problem) {
  section.value = problemSection(problem)
  if (problem.section === 'partner-profile') profileOpen.value = true
  if (problem.section === 'appearance') markerPicker.value?.reveal?.()
  if (problem.section === 'mail') mailOpen.value = true
  if (optionalFields.value.some(field => field.key === problem.field)) optionalOpen.value = true
  if (['status', 'priority'].includes(problem.field)) metadataOpen.value = true
  if (problem.field === 'deadlines') {
    await nextTick()
    await fundingPhases.value?.revealProblems()
  }
}
/** Validate all sections before saving, then keep the server's canonical response. */
async function submit() {
  if (!tagEditor.value?.commitPending()) { section.value = 'essentials'; return }
  if (!mailRulesForm.value?.validate()) { section.value = 'connections'; mailOpen.value = true; return }
  error.value = ''; problems.value = validateRecordDraft(draft, customFields.value)
  if (problems.value.length) { await revealProblem(problems.value[0]); return }
  const record = JSON.parse(JSON.stringify(draft))
  record.ownerName = props.members.find(member => member.userId === record.ownerId)?.displayName || record.ownerName
  if (record.kind === 'task') {
    record.data.assigneeName = props.members.find(member => member.userId === record.data.assigneeId)?.displayName || ''
    if (!['done', 'completed'].includes(record.status)) record.data.completedAt = null
  }
  if (record.kind === 'document' && !record.data.fileId) delete record.data.fileId
  try { const saved = await props.save(record); emit('saved', saved, { addAnother: addAnother.value && !props.record.id }) }
  catch (e) { error.value = e.message + (e.status === 409 ? ' Your draft is preserved. Close it and refresh to load the latest version.' : '') }
}
</script>

<template>
  <NcDialog :open="true" :name="record.id ? `Edit ${record.name}` : `New ${KIND_LABELS[record.kind].toLowerCase()}`" :no-close="busy || attachmentBusy" :close-on-click-outside="false" size="normal" class="vansor-dialog" @update:open="!$event && requestClose()">
    <div class="vansor-ui progressive-editor">
      <nav class="editor-sections" aria-label="Record editor sections">
        <NcButton v-for="item in sections" :key="item.id" variant="tertiary" :pressed="section === item.id" :disabled="busy" @click="section = item.id">{{ item.label }}<span v-if="problems.some(problem => problemSection(problem) === item.id)" class="danger-text"> · Check</span></NcButton>
        <NcActions force-menu force-name variant="tertiary" :menu-name="moreSectionLabel" aria-label="More record options" :disabled="busy">
          <NcActionButton close-after-click v-for="item in moreSections" :key="item.id" @click="section = item.id">{{ item.label }}{{ problems.some(problem => problemSection(problem) === item.id) ? ' · Check' : '' }}</NcActionButton>
        </NcActions>
      </nav>
      <form class="record-form" novalidate @submit.prevent="submit">
        <div class="modal-body">
          <div v-if="error" class="message error" role="alert">{{ error }}</div>
          <div v-if="problems.length" class="message error" role="alert"><strong>Check these details</strong><ul><li v-for="problem in problems" :key="problem.field"><button type="button" class="text-button" @click="revealProblem(problem)">{{ problem.message }}</button></li></ul></div>
          <fieldset :disabled="busy" class="form-fields">
            <section v-show="section === 'essentials'">
              <p class="editor-intro">Add what you know now. You can fill in the rest later.</p>
              <div class="field full"><NcTextField v-model="draft.name" :label="record.kind === 'person' ? 'Full name *' : record.kind === 'task' ? 'What needs to happen? *' : 'Name / title *'" maxlength="255" placeholder="A clear, recognisable name" /></div>
              <p v-if="duplicateNames.length" class="inline-warning">A {{ KIND_LABELS[draft.kind].toLowerCase() }} with this name already exists. Check the directory before creating a duplicate.</p>
              <div v-if="['organization', 'person'].includes(draft.kind)" class="field"><NcSelect v-model="draft.roles" :options="roles" input-label="Relationship roles" multiple placeholder="Choose all that apply" /></div>
              <TagEditor ref="tagEditor" v-model="draft.tags" :records="records" :disabled="busy" />
              <details class="editor-disclosure" :open="metadataOpen" @toggle="metadataOpen = $event.target.open"><summary>Status & importance <span>{{ titleCase(draft.status) }} · {{ titleCase(draft.priority) }}</span></summary><div class="field-grid"><label class="field-control field"><span>Status</span><select v-model="draft.status"><option v-for="status in statusOptions" :key="status" :value="status">{{ titleCase(status) }}</option></select></label><label class="field-control field"><span>Importance</span><select v-model="draft.priority"><option value="critical">Critical</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></label></div></details>
              <FileField v-if="draft.kind === 'document'" v-model="draft.data.fileId" :disabled="busy" @selected="selectedFile" @busy="attachmentBusy = $event" />
              <div class="field-grid"><RecordField v-for="field in mainFields" :key="field.key" :field="field" v-model="draft.data[field.key]" :records="records" :members="members" :record-id="draft.id" :disabled="busy" /></div>
              <details v-if="optionalFields.length" class="editor-disclosure" :open="optionalOpen" @toggle="optionalOpen = $event.target.open"><summary>Additional information <span>Optional</span></summary><div class="field-grid"><RecordField v-for="field in optionalFields" :key="field.key" :field="field" v-model="draft.data[field.key]" :records="records" :members="members" :record-id="draft.id" :disabled="busy" /></div></details>
              <LocationPicker v-if="['site', 'funding'].includes(draft.kind)" v-model="draft.data" :disabled="busy" />
              <MarkerAppearancePicker v-if="['organization', 'person', 'site'].includes(draft.kind)" ref="markerPicker" v-model="draft.data" :roles="markerParent?.roles || draft.roles" :disabled="busy" :location="draft.kind === 'site'" :inherited-data="markerParent?.data" />
              <div v-if="requiredCustomFields.length" class="editor-section"><h3>Required team details</h3><div class="field-grid"><RecordField v-for="field in requiredCustomFields" :key="field.key" :field="{ ...field, label: field.label || field.key, type: field.type === 'boolean' ? 'checkbox' : field.type }" v-model="draft.data.customFields[field.key]" :disabled="busy" /></div></div>
              <label v-if="draft.kind === 'feedback'" class="field-control field"><span>What should we change? *</span><textarea v-model="draft.data.description" rows="4" maxlength="20000" placeholder="Describe the change or issue…" /></label>
              <p v-if="draft.kind === 'site'" class="field-hint">Link the location to either an organisation or a person. Coordinates are optional; unmapped records remain visible in the directory.</p>
              <p v-if="hasDeadline" class="field-hint"><Icon name="clock" :size="18" />Dated work appears in Deadlines. Choose your Calendar in Workspace settings to sync while this app is open.</p>
            </section>
            <section v-if="supportsScheduledDates(draft.kind)" v-show="section === 'dates'">
              <h3 class="editor-section-title">Dates &amp; milestones</h3>
              <p class="editor-intro">Keep the main schedule, application phases and additional dates together. Date-only entries are all-day; enter the official time zone for a precise cutoff.</p>
              <div class="field-grid"><RecordField v-for="field in dateFields" :key="field.key" :field="field" v-model="draft.data[field.key]" :records="records" :members="members" :record-id="draft.id" :disabled="busy" /></div>
              <FundingDeadlinesEditor v-if="draft.kind === 'funding'" ref="fundingPhases" v-model="draft.data.deadlines" :disabled="busy" />
              <MilestonesEditor v-if="draft.kind === 'project'" v-model="draft.data.milestones" :disabled="busy" />
              <ScheduledDatesEditor v-model="draft.data.scheduledDates" :disabled="busy" />
            </section>
            <section v-show="section === 'details'">
              <h3 class="editor-section-title">More details</h3><p class="editor-intro">Add useful context and any details your team needs.</p>
              <details v-if="['organization', 'person'].includes(draft.kind)" class="editor-disclosure" :open="profileOpen" @toggle="profileOpen = $event.target.open"><summary>Capabilities & partnering <span>Skills, resources, experience and evidence</span></summary><StakeholderProfileFields v-model="draft.data" :kind="draft.kind" :disabled="busy" /></details>
              <div class="field-grid"><RecordField v-for="field in fields.filter(item => item.section === 'details' && !dateFields.includes(item))" :key="field.key" :field="field" v-model="draft.data[field.key]" :records="records" :members="members" :record-id="draft.id" :disabled="busy" /></div>
              <label v-if="draft.kind !== 'feedback'" class="field-control field"><span>Notes / context</span><textarea v-model="draft.data.description" rows="4" maxlength="20000" placeholder="Useful context for your team…" /></label>
              <CustomDetails v-model="draft.data.customFields" :definitions="customFields" :disabled="busy" />
            </section>
            <section v-show="section === 'connections'">
              <h3 class="editor-section-title">Connections</h3><p class="editor-intro">Link the people, organisations and work that belong with this record.</p>
              <RecordField v-for="field in connectionFields" :key="field.key" :field="field" v-model="draft.data[field.key]" :records="records" :members="members" :record-id="draft.id" :disabled="busy" />
              <RecordField v-for="field in fields.filter(item => ['reference', 'references'].includes(item.type) && item.section !== 'connections')" :key="field.key" :field="field" v-model="draft.data[field.key]" :records="records" :members="members" :record-id="draft.id" :disabled="busy" />
              <p v-if="!connectionFields.length && !fields.some(item => ['reference', 'references'].includes(item.type))" class="muted">This record type does not need linked business records.</p>
              <div class="info-card"><Icon name="link" /><p>Use a Connection record to describe ownership, introductions or another relationship. Files are linked through Document records; Calendar and Deck connections are managed from the saved record.</p></div>
              <details class="editor-disclosure" :open="mailOpen" @toggle="mailOpen = $event.target.open"><summary>Email tracking <span>Optional</span></summary><MailRulesForm ref="mailRulesForm" v-model="draft.data" :disabled="busy" /></details>
            </section>
            <section v-show="section === 'access'" class="access-form">
              <h3 class="editor-section-title">Ownership & access</h3>
              <p v-if="!canManageAccess" class="field-hint">Only the record owner and workspace managers can change ownership and access.</p>
              <fieldset :disabled="!canManageAccess || busy"><label class="field-control field"><span>{{ ['organization', 'person', 'site'].includes(draft.kind) ? 'Relationship owner' : 'Owner' }}</span><select v-model="draft.ownerId"><option v-for="member in members" :key="member.userId" :value="member.userId">{{ member.displayName }}</option></select></label><label class="field-control field"><span>Visibility</span><select v-model="draft.visibility"><option value="workspace">Workspace members</option><option value="restricted">Restricted people</option></select></label>
                <div v-if="draft.visibility === 'restricted'" class="field"><span>Additional people who can see this record</span><label v-for="member in members.filter(item => item.userId !== draft.ownerId)" :key="member.userId" class="checkbox-label"><input v-model="draft.allowedUserIds" type="checkbox" :value="member.userId" />{{ member.displayName }}</label></div>
              </fieldset>
              <div class="info-card"><Icon name="shield" /><p>The owner and workspace managers retain access. Linked records keep their own restrictions. Sharing in Calendar, Deck and Files is managed in those apps.</p></div>
            </section>
          </fieldset>
        </div>
        <footer class="modal-footer"><label v-if="!record.id" class="checkbox-label"><input v-model="addAnother" type="checkbox" :disabled="busy" />Add another</label><span v-else class="muted">Revision {{ record.revision }}</span><div><NcButton variant="secondary" type="button" :disabled="busy" @click="requestClose">Cancel</NcButton><NcButton variant="primary" type="submit" :disabled="busy || attachmentBusy">{{ busy ? 'Saving…' : record.id ? 'Save changes' : 'Create record' }}<template #icon><Icon v-if="!busy" name="check" /></template></NcButton></div></footer>
      </form>
    </div>
  </NcDialog>
  <NcDialog v-if="confirmDiscard" :open="true" name="Discard unsaved changes?" class="vansor-dialog" @update:open="confirmDiscard = false"><p>Your changes have not been saved.</p><template #actions><NcButton variant="secondary" @click="confirmDiscard = false">Keep editing</NcButton><NcButton variant="error" @click="emit('close')">Discard changes</NcButton></template></NcDialog>
</template>
