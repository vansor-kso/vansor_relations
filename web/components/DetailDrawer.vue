<script setup>
import { computed, ref, watch } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcAppSidebarTab from '@nextcloud/vue/components/NcAppSidebarTab'
import FullRecordPage from './records/FullRecordPage.vue'
import FullRecordSection from './records/FullRecordSection.vue'
import FundingGantt from './funding/FundingGantt.vue'
import ProductVisuals from './products/ProductVisuals.vue'
import NcActions from '@nextcloud/vue/components/NcActions'
import NcActionButton from '@nextcloud/vue/components/NcActionButton'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from './Icon.vue'
import { fieldsFor } from '../lib/fields.js'
import ConnectionPanel from './ConnectionPanel.vue'
import IntegrationLinks from './IntegrationLinks.vue'
import FundingDetails from './funding/FundingDetails.vue'
import FundingPartnersPanel from './funding/FundingPartnersPanel.vue'
import StakeholderProfilePanel from './StakeholderProfilePanel.vue'
import FundingApplicationsPanel from './funding/FundingApplicationsPanel.vue'
import DocumentWorkspacePanel from './documents/DocumentWorkspacePanel.vue'
import MailPanel from './integrations/MailPanel.vue'
import StakeholderWork from './map/StakeholderWork.vue'
import StakeholderMarker from './map/StakeholderMarker.vue'
import ScheduledDatesPanel from './ScheduledDatesPanel.vue'
import { supportsScheduledDates } from '../lib/scheduled-dates.js'
import { dateLabel, isDone, KIND_LABELS, lastContact, money, overdue, relatedRecords, roleColor, safeUrl, titleCase } from '../lib/model.js'
import { documentUrl } from '../lib/documents/model.js'
import { api } from '../lib/api.js'
import { taskAssigneeLabel, taskScheduleLabel } from '../lib/task-display.js'

const props = defineProps({ fullPage: Boolean, record: Object, records: Array, members: Array, settings: Object, canEdit: Boolean, busy: Boolean, remove: Function, save: Function })
const emit = defineEmits(['close', 'open-page', 'edit', 'create', 'assess', 'select', 'toggle-task', 'archive', 'removed', 'notify', 'settings', 'changed', 'import'])
const expandedSites = ref(false); const expandedContacts = ref(false)
const tab = ref('overview'); const confirmingDelete = ref(false); const deleteError = ref('')
const documentPanel = ref(null)
const related = computed(() => relatedRecords(props.record, props.records))
const tasks = computed(() => related.value.filter(r => r.kind === 'task').sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || (a.data.dueAt || '').localeCompare(b.data.dueAt || '')))
const activities = computed(() => related.value.filter(r => r.kind === 'interaction').sort((a, b) => (b.data.occurredAt || '').localeCompare(a.data.occurredAt || '')))
const contacts = computed(() => related.value.filter(r => r.kind === 'person'))
const linkedDocuments = computed(() => related.value.filter(item => item.kind === 'document' && !item.deletedAt))
const loggedEmails = computed(() => activities.value.filter(item => item.data.channel === 'email' && !item.deletedAt))
const sites = computed(() => related.value.filter(r => r.kind === 'site'))
const work = computed(() => related.value.filter(r => ['opportunity', 'project', 'agreement', 'funding', 'initiative'].includes(r.kind)))
const details = computed(() => fieldsFor(props.record.kind).filter(f => f.type !== 'references' && !['mail', 'partner-profile'].includes(f.section) && props.record.data[f.key] !== undefined && props.record.data[f.key] !== null && props.record.data[f.key] !== '' && !['email', 'phone', 'website'].includes(f.key)))
const integrationKeys = new Set(['deckSource', 'calendarSource'])
const customDetails = computed(() => Object.fromEntries(Object.entries(props.record.data.customFields || {}).filter(([key]) => !integrationKeys.has(key))))
const contactDate = computed(() => lastContact(props.record.id, props.records))
const markerParent = computed(() => props.record.kind === 'site' ? props.records.find(item => item.id === (props.record.data.organizationId || props.record.data.personId)) || props.record : props.record)
/** A deliberate full-page Documents jump opens the existing lazy Files panel. */
function revealSection(id) { if (props.fullPage && id === 'documents') documentPanel.value?.reveal() }
function value(field) {
  const raw = props.record.data[field.key]
  if (field.type === 'reference') return props.records.find(r => r.id === raw)?.name || 'Unavailable record'
  if (field.type === 'date') return dateLabel(raw)
  if (field.type === 'schedule') return taskScheduleLabel(raw)
  if (field.type === 'member') return props.members?.find(member => member.userId === raw)?.displayName || (field.key === 'assigneeId' ? props.record.data.assigneeName : '') || String(raw)
  if (field.type === 'members') return (Array.isArray(raw) ? raw : []).map(id => props.members?.find(member => member.userId === id)?.displayName || id).join(', ')
  if (field.type === 'checkbox') return raw ? 'Yes' : 'No'
  if (Array.isArray(raw)) return raw.join(', ')
  return String(raw)
}
/** Resolve private Files links for the current viewer on demand and discard stale lookups. */
async function openFile(item) {
  const fileId = item.data.fileId
  const ownerId = props.record.id
  try {
    const result = await api(`/files/${encodeURIComponent(fileId)}`)
    if (ownerId !== props.record.id || !props.records.some(row => row.id === item.id && !row.deletedAt && row.data.fileId === fileId)) return
    const url = documentUrl(result.url || result.file?.url || result.downloadUrl || result.file?.downloadUrl)
    if (!url) throw new Error('The server did not return an accessible file link.')
    window.open(url, '_blank', 'noopener,noreferrer')
  } catch (e) { emit('notify', e.message, 'error') }
}
async function deleteRecord() {
  deleteError.value = ''
  try { await props.remove(props.record); emit('removed') }
  catch (e) { deleteError.value = e.message }
}
watch(() => props.record.id, () => { tab.value = 'overview'; confirmingDelete.value = false; deleteError.value = ''; expandedSites.value = false; expandedContacts.value = false })
</script>

<template>
  <component :is="fullPage ? FullRecordPage : NcAppSidebar" :key="fullPage ? record.id : 'sidebar'" v-model:active="tab" :funding="fullPage ? record.kind === 'funding' : undefined" :name="record.name" :title="record.name" :subname="record.data.jobTitle || record.data.industry || KIND_LABELS[record.kind]" :compact="!fullPage" :class="fullPage ? 'relations-full-record' : 'relations-record-sidebar'" @close="emit('close')" @reveal-section="revealSection">
    <template v-if="['organization', 'person', 'site'].includes(record.kind)" #header><div class="record-marker-header"><StakeholderMarker :record="markerParent" :site="record.kind === 'site' ? record : undefined" :size="48" /></div></template>
    <template v-if="canEdit" #secondary-actions>
      <NcActionButton close-after-click @click="emit('edit', record)"><template #icon><Icon name="edit" :size="20" /></template>Edit record</NcActionButton>
    </template>
    <template #description>
      <div class="record-intro">
      <NcButton v-if="!fullPage && ['funding', 'initiative', 'opportunity'].includes(record.kind)" variant="secondary" @click="emit('open-page', record.id)">Open full page</NcButton>
      <div class="record-summary vansor-ui"><p v-if="record.data.doNotContact" class="contact-restriction"><Icon name="alert" />Do not contact · check contact preferences before outreach.</p>
        <div class="role-stack"><span v-for="role in record.roles" :key="role" class="role-tag" :style="{ '--role-color': roleColor(role) }">{{ role }}</span><span class="status-pill" :class="record.status">{{ titleCase(record.status) }}</span><span v-if="record.visibility === 'restricted'" class="status-pill"><Icon name="shield" :size="13" />Restricted</span></div>
<div class="drawer-facts"><div><span>Importance</span><strong class="priority-label" :class="record.priority"><i></i>{{ titleCase(record.priority) }}</strong></div><div><span>{{ ['organization', 'person', 'site'].includes(record.kind) ? 'Relationship owner' : 'Owner' }}</span><strong>{{ record.ownerName || 'Unassigned' }}</strong></div></div>
    <div v-if="canEdit && ['organization','person'].includes(record.kind)" class="drawer-quick-actions"><NcButton variant="primary" size="small" @click="emit('create', 'interaction', record)"><template #icon><Icon name="plus" :size="16" /></template>{{ record.data.doNotContact ? 'Log internal note' : 'Log interaction' }}</NcButton><NcButton variant="secondary" size="small" @click="emit('create', 'task', record)"><template #icon><Icon name="tasks" :size="16" /></template>Follow up</NcButton></div>
          </div>
      </div>
    </template>
    <component :is="fullPage ? FullRecordSection : NcAppSidebarTab" id="overview" name="Summary" :order="0">
      <template #icon><Icon name="building" :size="20" /></template>
      <div class="drawer-scroll vansor-ui">
<div v-if="record.data.email || record.data.phone || safeUrl(record.data.website)" class="contact-links"><a v-if="record.data.email && !record.data.doNotContact" :href="`mailto:${encodeURIComponent(record.data.email)}`"><Icon name="mail" :size="16" />{{ record.data.email }}</a><a v-if="record.data.phone && !record.data.doNotContact" :href="`tel:${record.data.phone.replace(/[^+\d]/g, '')}`"><Icon name="phone" :size="16" />{{ record.data.phone }}</a><a v-if="safeUrl(record.data.website)" :href="safeUrl(record.data.website)" target="_blank" rel="noopener noreferrer"><Icon name="globe" :size="16" />{{ record.data.website.replace(/^https?:\/\//, '') }}<Icon name="arrow" :size="13" /></a></div>
        <p v-if="record.data.doNotContact" class="muted">{{ [record.data.email, record.data.phone].filter(Boolean).join(' · ') }}</p>
        <FundingDetails @edit-dates="emit('edit', record, 'dates')" v-if="record.kind === 'funding'" :expanded="fullPage" :record="record" :can-edit="canEdit" @assess="emit('assess', $event)" @create="(kind, related) => emit('create', kind, related)" />
        <ProductVisuals v-if="fullPage && record.kind === 'initiative' && ['product', 'idea', 'theme'].includes(record.data.initiativeType)" :record="record" :records="records" :rubric="settings?.productPriorityRubric" :weights="settings?.priorityWeights" :can-edit="canEdit" :busy="busy" @select="emit('select', $event)" @edit="record => emit('edit', record, 'connections')" @assess="emit('assess', $event)" @documents="tab = ''; $nextTick(() => tab = 'documents')" />
        <section v-if="fullPage && ['funding', 'initiative', 'opportunity'].includes(record.kind)" class="drawer-section" data-record-section="schedule" tabindex="-1" aria-label="Schedule and deadlines"><div class="section-line"><h3>Schedule &amp; deadlines</h3><NcButton v-if="canEdit" variant="secondary" size="small" @click="emit('edit', record, 'dates')">Edit dates</NcButton></div><FundingGantt single-record :key="record.id" :records="[record]" :all-records="records" :can-edit="canEdit" @select="emit('select', $event)" @edit="record => emit('edit', record, 'dates')" /></section>
        <div v-if="record.tags?.length || canEdit" class="drawer-section"><div class="section-line"><h3>Tags</h3><button v-if="canEdit" class="text-button" @click="emit('edit', record)">{{ record.tags?.length ? 'Edit tags' : 'Add tags' }}</button></div><div v-if="record.tags?.length" class="tag-list"><span v-for="tag in record.tags" :key="tag">{{ tag }}</span></div><p v-else class="muted">Add labels such as RESEARCH, CUSTOMER or PARTNER.</p></div>
        <div v-if="record.data.description" class="drawer-section"><h3>{{ ['organization', 'person'].includes(record.kind) ? 'Relationship context' : 'About this record' }}</h3><p class="preserve-lines">{{ record.data.description }}</p></div>
        <StakeholderProfilePanel v-if="['organization', 'person'].includes(record.kind)" :record="record" :can-edit="canEdit" :busy="busy" :save="save" @notify="(message, type) => emit('notify', message, type)" />
        <FundingPartnersPanel v-if="record.kind === 'funding'" :record="record" :records="records" :can-edit="canEdit" :busy="busy" :save="save" @select="emit('select', $event)" @create="(kind, related) => emit('create', kind, related)" @notify="(message, type) => emit('notify', message, type)" />
        <FundingApplicationsPanel :full-page="fullPage" @open-page="emit('open-page', $event)" @focus-round="tab = 'applications'" :data-record-section="fullPage ? 'applications' : undefined" :tabindex="fullPage ? -1 : undefined" v-if="record.kind === 'funding'" :record="record" :records="records" :can-edit="canEdit" :busy="busy" :save="save" @select="emit('select', $event)" @create="(kind, related) => emit('create', kind, related)" @notify="(message, type) => emit('notify', message, type)" />
        <div :data-record-section="fullPage ? 'documents' : undefined" :tabindex="fullPage ? -1 : undefined" :aria-label="fullPage ? 'Documents and checklist' : undefined">
          <div v-if="linkedDocuments.length" class="drawer-section">
            <h3>Linked documents</h3>
            <div v-for="item in linkedDocuments" :key="item.id" class="linked-document-row">
              <button class="linked-record" @click="emit('select', item.id)">
                <Icon name="document" /><span>{{ item.name }}</span><Icon name="chevron" :size="15" />
              </button>
              <NcButton v-if="item.data.fileId" variant="secondary" size="small" :aria-label="`Open ${item.name} in Files`" @click="openFile(item)">Open in Files</NcButton>
              <a v-if="safeUrl(item.data.url)" :href="safeUrl(item.data.url)" target="_blank" rel="noopener noreferrer">Open link <Icon name="arrow" :size="14" /></a>
            </div>
          </div>
          <DocumentWorkspacePanel ref="documentPanel" :key="`${record.workspaceId}:${record.id}`" :record="record" :records="records" :can-edit="canEdit" :busy="busy" :save="save" :active="fullPage || tab === 'overview'" @changed="emit('changed', $event)" @notify="(message, type) => emit('notify', message, type)" @settings="emit('settings')" @select="emit('select', $event)" /></div>
        <div v-if="record.kind === 'initiative' && canEdit" class="drawer-section button-row wrap"><NcButton variant="primary" @click="emit('assess', record)">Review priority assessment</NcButton><NcButton variant="secondary" @click="emit('edit', record)">Details, schedule & access</NcButton></div>
        <div v-if="record.kind === 'task'" class="info-card" :class="{ overdue: overdue(record) }"><Icon name="clock" /><div><strong>{{ isDone(record) ? 'Completed' : record.data.dueAt ? `Due ${taskScheduleLabel(record.data.dueAt)}` : 'No deadline' }}</strong><p :title="taskAssigneeLabel(record, members)">Assigned to {{ taskAssigneeLabel(record, members) }}</p><small v-if="record.data.dueAt?.includes('T')" class="muted">Time shown in your local time zone.</small><button v-if="canEdit" class="text-button" @click="emit('toggle-task', record)">{{ isDone(record) ? 'Reopen follow-up' : 'Mark completed' }}</button></div></div>
        <div v-if="record.kind === 'opportunity'" class="opportunity-value"><span>{{ titleCase(record.data.stage) }}</span><strong>{{ money(record.data.amount, record.data.currency) }}</strong><small>{{ record.data.probability || 0 }}% probability · {{ money((record.data.amount || 0) * (record.data.probability || 0) / 100, record.data.currency) }} weighted</small></div>
        <div v-if="record.kind === 'document'" class="button-row"><a v-if="safeUrl(record.data.url)" class="button primary small" :href="safeUrl(record.data.url)" target="_blank" rel="noopener noreferrer">Open document<Icon name="arrow" :size="16" /></a><NcButton v-if="record.data.fileId" variant="secondary" size="small" @click="openFile(record)">Open Nextcloud file<template #icon><Icon name="document" :size="16" /></template></NcButton></div>
        <ScheduledDatesPanel v-if="supportsScheduledDates(record.kind)" :record="record" :can-edit="canEdit" :busy="busy" :save="save" @calendar="tab = 'links'" @notify="(message, type) => emit('notify', message, type)" />
        <template v-if="['organization','person'].includes(record.kind)">
          <StakeholderWork :record="record" :records="records" :members="members || []" :can-edit="canEdit" :busy="busy" :save="save" @select="emit('select', $event)" @create="(kind, related) => emit('create', kind, related)" @toggle-task="emit('toggle-task', $event)" @notify="(message, type) => emit('notify', message, type)" />
          <div class="last-contact"><Icon name="history" :size="15" /><span>Last contact: {{ contactDate ? dateLabel(contactDate) : 'not yet logged' }}</span></div>
        </template>
        <div v-if="['organization','person'].includes(record.kind)" class="drawer-section"><div class="section-line"><h3>Locations <span>{{ sites.length }}</span></h3><button v-if="canEdit" class="text-button" @click="emit('create', 'site', record)"><Icon name="plus" :size="15" />Add</button></div><button v-for="site in (expandedSites ? sites : sites.slice(0, 3))" :key="site.id" class="linked-record location-record" @click="emit('select', site.id)"><Icon name="pin" :size="18" /><span><strong>{{ site.name }}</strong><small>{{ [site.data.city, site.data.country].filter(Boolean).join(', ') || 'Address to add' }} · {{ titleCase(site.data.precision || 'unknown') }}</small></span><Icon name="chevron" :size="15" /></button><button v-if="sites.length > 3" class="text-button" @click="expandedSites = !expandedSites">{{ expandedSites ? 'Show fewer locations' : `Show all ${sites.length} locations` }}</button><p v-if="!sites.length" class="muted">No location added. This record remains in the directory.</p></div>
        <div v-if="record.kind === 'organization'" class="drawer-section"><div class="section-line"><h3>People <span>{{ contacts.length }}</span></h3><button v-if="canEdit" class="text-button" @click="emit('create', 'person', record)"><Icon name="plus" :size="15" />Add</button></div><button v-for="person in (expandedContacts ? contacts : contacts.slice(0, 3))" :key="person.id" class="linked-record" @click="emit('select', person.id)"><StakeholderMarker :record="person" :size="30" /><span><strong>{{ person.name }}</strong><small>{{ person.data.jobTitle || person.data.email }}</small></span><Icon name="chevron" :size="15" /></button><button v-if="contacts.length > 3" class="text-button" @click="expandedContacts = !expandedContacts">{{ expandedContacts ? 'Show fewer people' : `Show all ${contacts.length} people` }}</button><p v-if="!contacts.length" class="muted">Link the people you work with here.</p></div>
        <details v-if="details.length || record.data.milestones?.length || Object.keys(customDetails).length" :open="fullPage" class="drawer-disclosure"><summary>More details</summary>
        <div v-if="details.length" class="drawer-section"><h3>Details</h3><dl class="detail-list"><template v-for="field in details" :key="field.key"><dt>{{ field.label }}</dt><dd><button v-if="field.type === 'reference' && records.some(r => r.id === record.data[field.key])" class="text-button" @click="emit('select', record.data[field.key])">{{ value(field) }}</button><a v-else-if="field.type === 'url' && safeUrl(record.data[field.key])" :href="safeUrl(record.data[field.key])" target="_blank" rel="noopener noreferrer">{{ value(field) }}</a><span v-else :class="{ 'preserve-lines': field.type === 'textarea' }">{{ value(field) }}</span></dd></template></dl></div>
        <div v-if="record.data.milestones?.length" class="drawer-section"><h3>Milestones</h3><div v-for="milestone in record.data.milestones" :key="milestone.id || milestone.name" class="milestone-display"><Icon :name="milestone.done ? 'check' : 'clock'" :size="17" /><span>{{ milestone.name }}<small>{{ dateLabel(milestone.dueAt) }}</small></span></div></div>
        <div v-if="Object.keys(customDetails).length" class="drawer-section"><h3>Custom details</h3><dl class="detail-list"><template v-for="(custom, key) in customDetails" :key="key"><dt>{{ titleCase(key) }}</dt><dd>{{ custom }}</dd></template></dl></div>
        </details>
        <details class="drawer-disclosure"><summary>Record information & management</summary>
<div class="drawer-metadata"><Icon name="shield" :size="14" /><span>{{ record.visibility === 'restricted' ? 'Restricted access' : 'Workspace visibility' }} · Revision {{ record.revision }}<br />Updated {{ dateLabel(record.updatedAt) }}</span></div>
      <div v-if="canEdit" class="drawer-management"><button class="text-button" :disabled="busy" @click="emit('archive', record)"><Icon name="archive" :size="15" />{{ record.status === 'archived' ? 'Unarchive' : 'Archive record' }}</button><button class="text-button danger-text" @click="confirmingDelete = !confirmingDelete"><Icon name="trash" :size="15" />Delete</button></div>
      <div v-if="confirmingDelete" class="delete-confirm"><strong>Move this record to deleted records?</strong><p>Existing references must be removed first. A workspace manager can restore deleted records.</p><p v-if="deleteError" class="danger-text" role="alert">{{ deleteError }}</p><div class="button-row"><NcButton variant="error" size="small" :disabled="busy" @click="deleteRecord">{{ busy ? 'Deleting…' : 'Delete record' }}</NcButton><NcButton variant="secondary" size="small" @click="confirmingDelete = false">Cancel</NcButton></div></div>
        </details>

      </div>
    </component>
    <component :is="fullPage ? FullRecordSection : NcAppSidebarTab" id="work" name="Work" :order="1">
      <template #icon><Icon name="tasks" :size="20" /></template>
      <div class="drawer-scroll vansor-ui">
<div class="section-line"><h3>Follow-ups</h3><button v-if="canEdit" class="text-button" @click="emit('create', 'task', record)"><Icon name="plus" :size="15" />Add</button></div><div v-for="task in tasks" :key="task.id" class="mini-task" :class="{ done: isDone(task) }"><button :disabled="!canEdit || busy" class="task-check" :class="{ checked: isDone(task) }" :aria-label="`${isDone(task) ? 'Reopen' : 'Complete'} ${task.name}`" @click="emit('toggle-task', task)"><Icon v-if="isDone(task)" name="check" :size="13" /></button><button class="unstyled text-left" @click="emit('select', task.id)"><strong>{{ task.name }}</strong><small :class="{ 'danger-text': overdue(task) }" :title="task.data.dueAt || 'No deadline'">{{ taskScheduleLabel(task.data.dueAt) }}</small><small :title="taskAssigneeLabel(task, members)" :aria-label="`Assigned to ${taskAssigneeLabel(task, members)}`">{{ taskAssigneeLabel(task, members, 2) }}</small></button></div><p v-if="!tasks.length" class="muted">No follow-ups linked.</p><div class="drawer-section"><h3>Linked work</h3><button v-for="item in work" :key="item.id" class="linked-record" @click="emit('select', item.id)"><Icon :name="item.kind === 'opportunity' ? 'pipeline' : 'folder'" :size="19" /><span><strong>{{ item.name }}</strong><small>{{ KIND_LABELS[item.kind] }} · {{ titleCase(item.data.stage || item.status) }}</small></span><Icon name="chevron" :size="15" /></button><p v-if="!work.length" class="muted">No linked work yet.</p><NcActions v-if="canEdit" force-menu force-name menu-name="Add linked work" aria-label="Add linked work" variant="secondary" size="small"><NcActionButton close-after-click @click="emit('create', 'opportunity', record)">Opportunity</NcActionButton><NcActionButton close-after-click @click="emit('create', 'project', record)">Project</NcActionButton><NcActionButton close-after-click @click="emit('create', 'agreement', record)">Agreement</NcActionButton></NcActions></div>
        <details class="drawer-disclosure"><summary>Activity history <span>{{ activities.length }}</span></summary>
<div class="section-line"><h3>Relationship timeline</h3><button v-if="canEdit" class="text-button" @click="emit('create', 'interaction', record)"><Icon name="plus" :size="15" />Log</button></div><div v-for="activity in activities" :key="activity.id" class="timeline-entry"><span class="timeline-dot"><Icon :name="activity.data.channel === 'email' ? 'mail' : activity.data.channel === 'call' ? 'phone' : 'message'" :size="15" /></span><div><small>{{ dateLabel(activity.data.occurredAt) }} · {{ titleCase(activity.data.channel) }}{{ !activity.data.completed && activity.data.channel !== 'note' ? ' · Planned' : '' }}</small><button class="text-button" @click="emit('select', activity.id)">{{ activity.name }}</button><p>{{ activity.data.summary || activity.data.description }}</p><p v-if="activity.data.outcome"><strong>Outcome:</strong> {{ activity.data.outcome }}</p><p v-if="activity.data.nextStep"><strong>Next:</strong> {{ activity.data.nextStep }}</p><small>{{ activity.ownerName }}</small></div></div><div v-if="!activities.length" class="small-empty"><Icon name="history" :size="28" /><p>No interactions logged yet. Capture the next call, meeting or note.</p></div>

        </details>
      </div>
    </component>
    <component :is="fullPage ? FullRecordSection : NcAppSidebarTab" id="emails" name="Emails" :order="2"><template #icon><Icon name="mail" :size="20" /></template><div class="drawer-scroll vansor-ui">
        <div v-if="loggedEmails.length" class="drawer-section">
          <h3>Logged email activity</h3>
          <div v-for="item in loggedEmails" :key="item.id" class="logged-email">
            <button class="linked-record" @click="emit('select', item.id)">
              <Icon name="mail" /><span><strong>{{ item.name }}</strong><small>{{ item.data.completed ? 'Logged' : 'Planned' }}<template v-if="item.data.occurredAt"> · {{ dateLabel(item.data.occurredAt) }}</template></small></span>
              <Icon name="chevron" :size="15" />
            </button>
            <details v-if="item.data.summary || item.data.description"><summary>Read logged text</summary><p class="preserve-lines">{{ item.data.summary || item.data.description }}</p></details>
          </div>
        </div>
        <MailPanel :record="record" :active="fullPage || tab === 'emails'" :can-edit="canEdit" :busy="busy" :save="save" @notify="(message, type) => emit('notify', message, type)" /></div></component>
    <component :is="fullPage ? FullRecordSection : NcAppSidebarTab" v-if="!['view', 'feedback'].includes(record.kind)" id="links" :name="fullPage ? 'Connections' : 'Links'" :order="3">
      <template #icon><Icon name="link" :size="20" /></template>
      <div class="drawer-scroll vansor-ui">
        <ConnectionPanel :record="record" :records="records" :can-edit="canEdit" :save="save" :busy="busy" @select="emit('select', $event)" @create="(kind, related) => emit('create', kind, related)" @notify="(message, type) => emit('notify', message, type)" />
        <IntegrationLinks @create="(kind, related) => emit('create', kind, related)" :record="record" :records="records" :members="members || []" :can-edit="canEdit" @changed="emit('changed', $event)" @import="emit('import', $event, record)" @settings="emit('settings')" @notify="(message, type) => emit('notify', message, type)" />
      </div>
    </component>
  </component>
</template>

<style scoped>
.linked-document-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 8px; }
.linked-document-row > button.linked-record { flex: 1 1 160px; min-width: 0; overflow-wrap: anywhere; }
.linked-document-row > a { display: inline-flex; align-items: center; gap: 4px; font-size: .875rem; }
.logged-email details { margin: 4px 0 12px 28px; overflow-wrap: anywhere; }
.logged-email summary { cursor: pointer; font-size: .875rem; }
.logged-email p { margin-top: 8px; line-height: 1.6; }
</style>
