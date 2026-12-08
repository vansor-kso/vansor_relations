<script setup>
import { computed, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from './Icon.vue'
import { buildDeadlines } from '../lib/deadlines.js'
import { dateLabel, titleCase } from '../lib/model.js'
import { taskAssigneeLabel, taskScheduleLabel } from '../lib/task-display.js'
const props = defineProps({ records: Array, members: Array, userId: String, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['select', 'edit', 'create', 'toggle-task', 'milestone', 'scheduled-date', 'settings'])
const period = ref('upcoming'); const category = ref(''); const owner = ref(''); const completed = ref(false); const advanced = ref(false)
const all = computed(() => buildDeadlines(props.records))
const counts = computed(() => ({ overdue: all.value.filter(item => !item.completed && item.days < 0).length, today: all.value.filter(item => !item.completed && item.days === 0).length, week: all.value.filter(item => !item.completed && item.days >= 0 && item.days <= 7).length }))
const advancedCount = computed(() => Number(Boolean(category.value)) + Number(completed.value))
const visible = computed(() => all.value.filter(item => (completed.value || !item.completed) && (!category.value || item.category === category.value)
  && (!owner.value || item.ownerIds.includes(owner.value))
  && (period.value === 'all' || (period.value === 'overdue' ? item.days < 0 : period.value === 'today' ? item.days === 0 : period.value === 'week' ? item.days >= 0 && item.days <= 7 : item.days >= 0 && item.days <= 30))))
const categories = ['follow-up', 'funding', 'initiative', 'review', 'document', 'agreement', 'notice', 'project', 'milestone', 'opportunity', 'relationship', 'scheduled']
function categoryLabel(value) { return value === 'scheduled' ? 'Dates & milestones' : titleCase(value) }
function ownerName(id) { return props.members.find(member => member.userId === id)?.displayName || 'Unassigned' }
function assignedLabel(item, maximum = Infinity) { return item.record.kind === 'task' ? taskAssigneeLabel(item.record, props.members, maximum) : ownerName(item.ownerId) }
</script>
<template>
  <section class="page-section deadlines-page">
    <header class="page-heading"><div><h1>Deadlines</h1><p>See what is due next. Open a date to review or update the work behind it.</p></div><NcButton v-if="canEdit" variant="primary" @click="emit('create', 'task')"><template #icon><Icon name="plus" /></template>Add task</NcButton></header>
    <div class="work-primary-controls">
      <label>When<select v-model="period" aria-label="Deadline period"><option value="upcoming">Next 30 days</option><option value="overdue">Overdue ({{ counts.overdue }})</option><option value="today">Today ({{ counts.today }})</option><option value="week">Next 7 days ({{ counts.week }})</option><option value="all">All dates</option></select></label>
      <label>Responsibility<select v-model="owner" aria-label="Deadline owner"><option value="">Everyone</option><option :value="userId">Assigned to me</option><option v-for="member in members.filter(item => item.userId !== userId)" :key="member.userId" :value="member.userId">{{ member.displayName }}</option></select></label>
      <NcButton variant="tertiary" :aria-expanded="advanced" aria-controls="deadline-more-filters" @click="advanced = !advanced">{{ advanced ? 'Fewer filters' : 'More filters' }}{{ advancedCount ? ` (${advancedCount})` : '' }}</NcButton>
    </div>
    <div v-if="advanced" id="deadline-more-filters" class="work-advanced-controls"><label>Type<select v-model="category" aria-label="Deadline type"><option value="">All deadline types</option><option v-for="item in categories" :key="item" :value="item">{{ categoryLabel(item) }}</option></select></label><label class="checkbox-label"><input v-model="completed" type="checkbox" />Include completed</label><NcButton v-if="advancedCount" variant="tertiary" size="small" @click="category = ''; completed = false">Clear extra filters</NcButton></div>
    <p class="work-result-count muted" role="status">{{ visible.length }} {{ visible.length === 1 ? 'date' : 'dates' }}</p>
    <div v-if="visible.length" class="deadline-list">
      <article v-for="item in visible" :key="item.id" class="deadline-row" :class="{ overdue: item.days < 0 && !item.completed, completed: item.completed }">
        <div class="deadline-date"><strong :title="item.dueAt || (item.record.kind === 'task' ? item.record.data.dueAt : item.date)">{{ item.dueAt ? taskScheduleLabel(item.dueAt) : item.record.kind === 'task' ? taskScheduleLabel(item.record.data.dueAt) : dateLabel(item.date) }}</strong><small>{{ item.completed ? 'Completed' : item.days < 0 ? `${-item.days} ${item.days === -1 ? 'day' : 'days'} overdue` : item.days === 0 ? 'Today' : item.days === 1 ? 'Tomorrow' : `In ${item.days} days` }}</small></div>
        <button class="unstyled text-left deadline-title" @click="emit('select', item.recordId)"><strong>{{ item.label }}</strong><small :title="assignedLabel(item)" :aria-label="`${categoryLabel(item.category)} · Assigned to ${assignedLabel(item)}`">{{ categoryLabel(item.category) }} · {{ assignedLabel(item, 2) }}</small></button>
        <div class="button-row wrap"><NcButton v-if="canEdit && item.record.kind === 'task'" variant="tertiary" size="small" :disabled="busy" @click="emit('toggle-task', item.record)">{{ item.completed ? 'Reopen' : 'Complete' }}</NcButton><NcButton v-else-if="canEdit && item.category === 'milestone'" variant="tertiary" size="small" :disabled="busy" @click="emit('milestone', item)">{{ item.completed ? 'Reopen' : 'Complete' }}</NcButton><NcButton v-else-if="canEdit && item.category === 'scheduled'" variant="tertiary" size="small" :disabled="busy" @click="emit('scheduled-date', item)">{{ item.completed ? 'Reopen' : 'Complete' }}</NcButton><NcButton v-if="canEdit" variant="tertiary" size="small" :aria-label="`Edit ${item.record.name}`" @click="emit('edit', item.record)"><template #icon><Icon name="edit" /></template></NcButton></div>
      </article>
    </div>
    <div v-else class="empty-state"><Icon name="check" :size="40" /><h3>No matching deadlines</h3><p>Choose another period or add a dated task. Dates on customers, proposals and projects also appear here.</p></div>
    <details class="work-options deadline-calendar-help"><summary>Calendar connection</summary><p>These dates come from records you can access. Choose a writable calendar to synchronize while Relations is open.</p><NcButton variant="secondary" size="small" @click="emit('settings')">Calendar settings</NcButton></details>
  </section>
</template>
