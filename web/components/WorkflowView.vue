<script setup>
import NcButton from '@nextcloud/vue/components/NcButton'
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'
import StakeholderMarker from './map/StakeholderMarker.vue'
import { taskAssigneeLabel, taskScheduleLabel } from '../lib/task-display.js'
import { dateLabel, isDone, KIND_LABELS, money, overdue, references, STAGES, titleCase } from '../lib/model.js'
const props = defineProps({ records: Array, allRecords: Array, members: { type: Array, default: () => [] }, kind: String, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['select', 'create', 'toggle-task', 'move-stage'])
const filter = ref('open'); const dragged = ref(null); const overStage = ref('')
const pipelineLayout = ref('list'); const extraColumns = ref(false)
const labels = {
  task: ['Tasks', 'See the next action, who owns it and when it is due.'],
  interaction: ['Activity', 'Keep the conversations and decisions your team needs to remember.'],
  opportunity: ['Opportunities', 'Review each opportunity and choose the next step.'],
  project: ['Projects', 'Check progress, upcoming delivery and the next action.'],
  agreement: ['Agreements', 'Find a commitment and check its next renewal or end date.'],
  document: ['Documents', 'Find a linked file, its context and its next review date.'],
  relationship: ['Connections', 'See how two people or organisations are connected.'],
}
const items = computed(() => {
  let list = props.records.filter(r => r.kind === props.kind && r.status !== 'archived')
  if (props.kind === 'task') {
    if (filter.value === 'open') list = list.filter(r => !isDone(r))
    if (filter.value === 'overdue') list = list.filter(overdue)
    if (filter.value === 'completed') list = list.filter(isDone)
    return list.sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || (a.data.dueAt || '9999').localeCompare(b.data.dueAt || '9999'))
  }
  if (props.kind === 'interaction') return list.sort((a, b) => (b.data.occurredAt || '').localeCompare(a.data.occurredAt || ''))
  if (props.kind === 'agreement') return list.sort((a, b) => (a.data.renewalAt || a.data.endAt || '9999').localeCompare(b.data.renewalAt || b.data.endAt || '9999'))
  return list
})
const taskCounts = computed(() => {
  const tasks = props.records.filter(r => r.kind === 'task' && r.status !== 'archived')
  return { open: tasks.filter(r => !isDone(r)).length, overdue: tasks.filter(overdue).length, completed: tasks.filter(isDone).length, all: tasks.length }
})
const currencyTotals = computed(() => {
  const totals = {}
  for (const record of items.value.filter(r => !['won', 'lost'].includes(r.data.stage))) {
    const currency = record.data.currency || 'EUR'
    totals[currency] = (totals[currency] || 0) + (Number(record.data.amount) || 0)
  }
  return totals
})
/** Use accessible record details for connection names and saved marker appearances. */
function linkedRecord(id) { return props.allRecords.find(record => record.id === id) || { name: 'Not linked' } }
function name(id) { return linkedRecord(id).name || 'Not linked' }
function relatedLabel(record) { return references(record).map(name).filter(n => n !== 'Not linked').join(' · ') }
function stageItems(stage) { return items.value.filter(r => (r.data.stage || 'lead') === stage) }
function drop(stage) {
  overStage.value = ''
  if (dragged.value && props.canEdit) emit('move-stage', dragged.value, stage)
  dragged.value = null
}
function percent(project) { const points = project.data.milestones || []; return points.length ? Math.round(points.filter(p => p.done).length / points.length * 100) : 0 }
watch(() => props.kind, () => { filter.value = 'open'; extraColumns.value = false })
</script>

<template>
  <section class="page-section workflow-page" :class="{ 'pipeline-page': kind === 'opportunity' }">
    <header class="page-heading">
      <div><h1>{{ labels[kind]?.[0] }}<span class="count-pill">{{ items.length }}</span></h1><p>{{ labels[kind]?.[1] }}</p></div>
      <NcButton v-if="canEdit" variant="primary" @click="emit('create', kind)"><template #icon><Icon name="plus" :size="17" /></template>{{ kind === 'interaction' ? 'Log interaction' : kind === 'document' ? 'Link document' : kind === 'task' ? 'Add task' : `Add ${KIND_LABELS[kind].toLowerCase()}` }}</NcButton>
    </header>

    <template v-if="kind === 'task'">
      <div class="work-primary-controls"><label>Show tasks<select v-model="filter" aria-label="Task status"><option v-for="(count, key) in taskCounts" :key="key" :value="key">{{ titleCase(key) }} ({{ count }})</option></select></label><p class="muted">Open a task for its notes, links and Deck connection.</p></div>
      <div v-if="items.length" class="task-list">
        <div v-for="task in items" :key="task.id" class="task-row" :class="{ done: isDone(task), overdue: overdue(task) }">
          <button class="task-check" :class="{ checked: isDone(task) }" :aria-label="`${isDone(task) ? 'Reopen' : 'Complete'} ${task.name}`" :disabled="!canEdit || busy" @click="emit('toggle-task', task)"><Icon v-if="isDone(task)" name="check" :size="15" /></button>
          <button class="task-main unstyled text-left" @click="emit('select', task.id)"><strong>{{ task.name }}</strong><span class="task-context"><span>{{ relatedLabel(task) || 'Independent task' }}</span><span :title="taskAssigneeLabel(task, members)" :aria-label="`Assigned to ${taskAssigneeLabel(task, members)}`">{{ taskAssigneeLabel(task, members, 2) }}</span></span></button>
          <span class="due-label" :class="{ 'danger-text': overdue(task) }" :title="task.data.dueAt || 'No deadline'"><Icon name="clock" :size="14" />{{ taskScheduleLabel(task.data.dueAt) }}</span>
        </div>
      </div>
    </template>

    <template v-else-if="kind === 'opportunity'">
      <div class="work-primary-controls"><label>View<select v-model="pipelineLayout" aria-label="Opportunity view"><option value="list">List</option><option value="board">Board by stage</option></select></label><details class="work-options"><summary>Pipeline totals</summary><div class="pipeline-totals"><span v-for="(amount, currency) in currencyTotals" :key="currency">{{ money(amount, currency) }}</span><span v-if="!Object.keys(currencyTotals).length">No open value yet</span><p class="muted">Open opportunities, grouped by currency. Probability remains separate from importance.</p></div></details></div>
      <div v-if="pipelineLayout === 'list' && items.length" class="table-shell work-records-shell" tabindex="0" aria-label="Opportunities">
        <table class="work-records-table opportunity-table"><thead><tr><th>Opportunity</th><th>Stage</th><th>Value</th><th>Next step / date</th></tr></thead><tbody>
          <tr v-for="opportunity in items" :key="opportunity.id">
            <td class="work-name-cell"><button class="entity-cell" @click="emit('select', opportunity.id)"><span><strong>{{ opportunity.name }}</strong><small>{{ name(opportunity.data.organizationId) }}</small></span></button></td>
            <td data-label="Stage"><select v-if="canEdit" :value="opportunity.data.stage || 'lead'" :aria-label="`Change stage for ${opportunity.name}`" :disabled="busy" @change="emit('move-stage', opportunity, $event.target.value)"><option v-for="stage in STAGES" :key="stage" :value="stage">{{ titleCase(stage) }}</option></select><span v-else>{{ titleCase(opportunity.data.stage || 'lead') }}</span></td>
            <td data-label="Value">{{ money(opportunity.data.amount, opportunity.data.currency) }}<small class="block muted">{{ opportunity.data.probability || 0 }}% probability</small></td>
            <td data-label="Next step / date"><span>{{ opportunity.data.nextStep || 'Next step to agree' }}</span><small class="block muted">{{ dateLabel(opportunity.data.expectedCloseAt) }}</small></td>
          </tr>
        </tbody></table>
      </div>
      <div v-else-if="pipelineLayout === 'board'" class="pipeline-board" tabindex="0" aria-label="Opportunity board; scroll horizontally for more stages">
        <section v-for="stage in STAGES" :key="stage" class="pipeline-column" :class="{ 'drag-over': overStage === stage, 'closed-column': ['won','lost'].includes(stage) }" tabindex="0" :aria-label="`${titleCase(stage)} opportunities`" @dragover.prevent="overStage = stage" @dragleave="overStage = ''" @drop.prevent="drop(stage)">
          <header><h3>{{ titleCase(stage) }}</h3><span>{{ stageItems(stage).length }}</span></header>
          <article v-for="opportunity in stageItems(stage)" :key="opportunity.id" class="opportunity-card" :draggable="canEdit && !busy" @dragstart="dragged = opportunity" @dragend="dragged = null; overStage = ''">
            <small>{{ name(opportunity.data.organizationId) }}</small><button class="card-title" @click="emit('select', opportunity.id)">{{ opportunity.name }}</button><strong class="card-amount">{{ money(opportunity.data.amount, opportunity.data.currency) }}</strong><div class="card-meta"><span>{{ opportunity.data.probability || 0 }}% probability</span><span>{{ dateLabel(opportunity.data.expectedCloseAt) }}</span></div><p v-if="opportunity.data.nextStep">{{ opportunity.data.nextStep }}</p>
            <select v-if="canEdit" :value="opportunity.data.stage || 'lead'" :aria-label="`Change stage for ${opportunity.name}`" :disabled="busy" @change="emit('move-stage', opportunity, $event.target.value)"><option v-for="option in STAGES" :key="option" :value="option">{{ titleCase(option) }}</option></select>
          </article><p v-if="!stageItems(stage).length" class="column-empty">No opportunities</p>
        </section>
      </div>
    </template>

    <template v-else-if="kind === 'interaction'">
      <div v-if="items.length" class="activity-feed">
        <article v-for="activity in items" :key="activity.id" class="feed-entry">
          <div class="feed-icon"><Icon :name="activity.data.channel === 'email' ? 'mail' : activity.data.channel === 'call' ? 'phone' : 'message'" :size="20" /></div>
          <div class="feed-content"><div class="feed-meta"><span>{{ titleCase(activity.data.channel) }} · {{ activity.ownerName }}</span><time>{{ dateLabel(activity.data.occurredAt) }}</time></div><button class="card-title" @click="emit('select', activity.id)">{{ activity.name }}</button><span class="muted">{{ relatedLabel(activity) }}</span>
            <p v-if="activity.data.outcome"><strong>Outcome:</strong> {{ activity.data.outcome }}</p>
            <details v-if="activity.data.summary || activity.data.description || activity.data.actionItems" class="work-card-details"><summary>Notes & actions</summary><p class="preserve-lines">{{ activity.data.summary || activity.data.description }}</p><p v-if="activity.data.actionItems"><strong>Agreed actions:</strong> {{ activity.data.actionItems }}</p></details>
            <small v-if="!activity.data.completed && activity.data.channel !== 'note'" class="status-pill">Planned · not counted as contact</small><small v-else-if="activity.data.channel === 'note'" class="muted">Internal note</small>
          </div>
        </article>
      </div>
    </template>

    <template v-else-if="kind === 'project'">
      <div class="project-grid">
        <article v-for="project in items" :key="project.id" class="project-card">
          <div class="section-line"><span class="card-icon"><Icon name="folder" /></span><span class="status-pill">{{ titleCase(project.data.deliveryStatus || project.status) }}</span></div><button class="card-title" @click="emit('select', project.id)">{{ project.name }}</button><span class="muted">{{ relatedLabel(project) || 'No stakeholders linked yet' }}</span><p v-if="project.data.nextStep"><strong>Next step:</strong> {{ project.data.nextStep }}</p>
          <template v-if="project.data.milestones?.length"><div class="progress-line"><span>Milestones</span><strong>{{ project.data.milestones.filter(m => m.done).length }} / {{ project.data.milestones.length }}</strong></div><div class="progress-bar"><i :style="{ width: `${percent(project)}%` }"></i></div></template><p v-else class="muted">No milestones yet</p>
          <details v-if="project.data.description || project.data.projectCode || project.data.budget !== undefined" class="work-card-details"><summary>Project context</summary><p v-if="project.data.projectCode">Reference: {{ project.data.projectCode }}</p><p v-if="project.data.budget !== undefined">Budget: {{ money(project.data.budget, project.data.currency) }}</p><p class="preserve-lines">{{ project.data.description }}</p></details>
          <footer><span><Icon name="clock" :size="14" />{{ dateLabel(project.data.endAt) }}</span><button class="text-button" @click="emit('select', project.id)">Open project</button></footer>
        </article>
      </div>
    </template>

    <template v-else-if="kind === 'agreement' || kind === 'document'">
      <details class="work-options work-table-options"><summary>Display options</summary><label class="checkbox-label"><input v-model="extraColumns" type="checkbox" />Show type and owner columns</label></details>
      <div v-if="items.length" class="table-shell work-records-shell" tabindex="0" :aria-label="labels[kind]?.[0]">
        <table class="work-records-table" :class="{ 'extra-columns': extraColumns }"><thead><tr><th>{{ kind === 'agreement' ? 'Agreement' : 'Document' }}</th><th>Related to</th><th>{{ kind === 'agreement' ? 'Renewal / end date' : 'Review / expiry' }}</th><th v-if="extraColumns">Type</th><th v-if="extraColumns">Owner</th></tr></thead><tbody>
          <tr v-for="item in items" :key="item.id">
            <td class="work-name-cell"><button class="entity-cell" @click="emit('select', item.id)"><span class="card-icon"><Icon name="document" :size="19" /></span><span><strong>{{ item.name }}</strong><small v-if="kind === 'document'">{{ [item.data.version ? `Version ${item.data.version}` : '', item.data.fileId ? 'Nextcloud file' : item.data.url ? 'External link' : 'File to link'].filter(Boolean).join(' · ') }}</small><small v-else-if="item.data.autoRenew">Automatically renews</small></span></button></td>
            <td data-label="Related to">{{ relatedLabel(item) || 'Not linked' }}</td>
            <td :data-label="kind === 'agreement' ? 'Renewal / end date' : 'Review / expiry'">{{ dateLabel(kind === 'agreement' ? item.data.renewalAt || item.data.endAt : item.data.expiresAt) }}<small v-if="kind === 'agreement' && item.data.noticeDays" class="block muted">{{ item.data.noticeDays }} days’ notice</small></td>
            <td v-if="extraColumns" data-label="Type">{{ item.data.agreementType || item.data.documentType || 'Other' }}</td><td v-if="extraColumns" data-label="Owner">{{ item.ownerName }}</td>
          </tr>
        </tbody></table>
      </div>
      <p v-if="kind === 'document'" class="page-footnote">Open a document to view its file and connected work. File sharing stays managed in Nextcloud Files.</p>
    </template>

    <template v-else-if="kind === 'relationship'">
      <div class="relationship-list"><article v-for="relation in items" :key="relation.id" class="relationship-card"><button @click="emit('select', relation.data.sourceId)"><StakeholderMarker :record="linkedRecord(relation.data.sourceId)" :size="34" /><span>{{ name(relation.data.sourceId) }}</span></button><div><span class="relationship-type-label">{{ relation.data.relationshipType }}<Icon name="chevron" :size="16" /></span><small v-if="relation.data.startAt">Since {{ dateLabel(relation.data.startAt) }}</small></div><button @click="emit('select', relation.data.targetId)"><StakeholderMarker :record="linkedRecord(relation.data.targetId)" :size="34" /><span>{{ name(relation.data.targetId) }}</span></button><button class="icon-button" :aria-label="`Open ${relation.name}`" @click="emit('select', relation.id)"><Icon name="edit" :size="17" /></button></article></div>
    </template>

    <div v-if="!items.length && (kind !== 'opportunity' || pipelineLayout === 'list')" class="empty-state"><Icon :name="kind === 'task' ? 'tasks' : kind === 'interaction' ? 'history' : kind === 'relationship' ? 'link' : 'folder'" :size="38" /><h3>{{ kind === 'task' && filter === 'overdue' ? 'All caught up' : `No ${labels[kind]?.[0].toLowerCase()} here yet` }}</h3><p>{{ kind === 'task' && filter === 'overdue' ? 'There are no overdue tasks in this view.' : canEdit ? 'Use the add button above to create a record and connect it to the people involved.' : 'No records are available in this view. Try another view or ask a workspace editor to add one.' }}</p></div>
  </section>
</template>
