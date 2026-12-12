<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { workQueue, filterWork } from '../../lib/work-inbox.js'
import { taskAssigneeLabel, taskScheduleLabel } from '../../lib/task-display.js'

const props = defineProps({ records: Array, members: Array, userId: String, contextId: String, canEdit: Boolean, busy: Boolean })
const emit = defineEmits(['select', 'edit', 'complete'])
const person = ref('all')
const period = ref('all')
const now = ref(new Date())
const timer = setInterval(() => { now.value = new Date() }, 30000)
onBeforeUnmount(() => clearInterval(timer))
const page = ref(1)
const limit = 5
const tasks = computed(() => workQueue(props.records || [], props.contextId, now.value))
const assigned = computed(() => filterWork(tasks.value, person.value.startsWith('id:') ? 'person' : person.value, person.value.slice(3), props.userId))
const filters = computed(() => [
  ['all', 'All open'], ['late', 'Overdue'], ['today', 'Due today'], ['later', 'Upcoming'], ['undated', 'No date'],
].map(([key, label]) => ({ key, label, count: assigned.value.filter(row => key === 'all' || row.bucket === key).length })))
const visible = computed(() => assigned.value.filter(row => period.value === 'all' || row.bucket === period.value))
const pages = computed(() => Math.max(1, Math.ceil(visible.value.length / limit)))
const rows = computed(() => visible.value.slice((page.value - 1) * limit, page.value * limit))
watch([person, period, () => props.contextId], () => { page.value = 1 })
watch(pages, value => { page.value = Math.min(page.value, value) })
</script>
<template>
  <section class="task-inbox" aria-label="Task assignments">
    <header>
      <h3>Open tasks</h3>
      <label>Assigned to
        <select v-model="person">
          <option value="all">Everyone</option><option value="mine">Me</option>
          <option value="unassigned">Unassigned</option>
          <option v-for="member in members" :key="member.userId" :value="'id:' + member.userId">{{ member.displayName || member.userId }}</option>
        </select>
      </label>
    </header>
    <div class="due-filters" role="group" aria-label="Filter tasks by deadline">
      <button v-for="filter in filters" :key="filter.key" :aria-pressed="period === filter.key"
        :class="{ late: filter.key === 'late' && filter.count }" @click="period = filter.key">
        {{ filter.label }} <strong>{{ filter.count }}</strong>
      </button>
    </div>
    <p v-if="!rows.length" role="status">{{ tasks.length ? 'No open tasks match these filters.' : 'No open tasks. Create one or import cards from Deck.' }}</p>
    <article v-for="{ task, people, bucket } in rows" :key="task.id">
      <button class="task-name" @click="emit('select', task.id)">
        <strong>{{ task.name }}</strong>
        <span>{{ people.length ? taskAssigneeLabel(task, members) : 'Unassigned' }}</span>
      </button>
      <span :class="{ late: bucket === 'late' }">{{ bucket === 'late' ? 'Overdue · ' : '' }}{{ taskScheduleLabel(task.data.dueAt) }}</span>
      <div v-if="canEdit" class="task-actions">
        <NcButton size="small" :disabled="busy" :aria-label="'Assign ' + task.name" @click="emit('edit', task, 'essentials')">Assign</NcButton>
        <NcButton size="small" :disabled="busy" :aria-label="'Schedule ' + task.name" @click="emit('edit', task, 'dates')">Schedule</NcButton>
        <NcButton size="small" variant="tertiary" :disabled="busy" :aria-label="'Complete ' + task.name" @click="emit('complete', task)">Done</NcButton>
      </div>
    </article>
    <footer v-if="pages > 1">
      <NcButton size="small" :disabled="page === 1" @click="page--">Previous</NcButton>
      <span aria-live="polite">{{ page }} of {{ pages }}</span>
      <NcButton size="small" :disabled="page === pages" @click="page++">Next</NcButton>
    </footer>
  </section>
</template>
<style scoped>
.task-inbox { padding: 16px; margin-block: 16px 24px; border: 1px solid var(--line); border-radius: 14px; background:var(--paper); min-width:0; }
header, footer, label, .task-actions, .due-filters { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
header { justify-content:space-between; }
h3 { margin:0; }
label, select { min-width:0; max-width:100%; }
select { width:min(220px,100%); text-overflow:ellipsis; }
.due-filters { margin-block:14px; }
.due-filters button { padding:6px 13px; border:1px solid var(--line); border-radius:20px; background:var(--paper); color:var(--ink); min-height:34px; }
.due-filters strong { margin-inline-start:6px; }
.due-filters button[aria-pressed=true] { background:var(--teal); color:var(--color-primary-element-text,white); border-color:var(--teal); }
article { display:grid; grid-template-columns:minmax(0,1.6fr) minmax(0,1fr) auto; align-items:center; gap:12px; padding-block:10px; border-top:1px solid var(--line); }
.task-name { display:grid; gap:3px; background:none; border:0; padding:4px; margin:0; white-space:normal; text-align:start; height:auto; min-height:44px; min-width:0; line-height:1.45; color:var(--ink); }
.task-name:hover strong { text-decoration:underline; }
.task-name strong, .task-inbox span { overflow-wrap:anywhere; }
.task-inbox span,.task-inbox p { color:var(--muted); font-size:.9em; }
.task-inbox span.late, .due-filters button.late[aria-pressed=false] { color:var(--danger); }
footer { justify-content:flex-end; padding-top:8px; }
@media(max-width:1120px) { article { grid-template-columns:minmax(0,1fr); gap:5px; } }
</style>
