<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcTextField from '@nextcloud/vue/components/NcTextField'
import Icon from '../Icon.vue'
import { api } from '../../lib/api.js'
import { dateLabel, isDone, overdue, safeUrl } from '../../lib/model.js'
import { taskAssigneeLabel, taskScheduleLabel } from '../../lib/task-display.js'
import { buildStakeholderWorkIndex } from '../../lib/map/deadlines.js'

const props = defineProps({ record: Object, records: Array, members: { type: Array, default: () => [] }, canEdit: Boolean, busy: Boolean, save: Function })
const emit = defineEmits(['select', 'create', 'toggle-task', 'notify'])
const addingLink = ref(false); const linkName = ref(''); const linkUrl = ref(''); const error = ref(''); const savingLink = ref(false)
const showAllTasks = ref(false); const showAllDocuments = ref(false); const showAllLinks = ref(false)
const connected = computed(() => buildStakeholderWorkIndex(props.records).get(props.record.id) || [])
const tasks = computed(() => connected.value.filter(item => item.kind === 'task' && !isDone(item))
  .sort((a, b) => (a.data.dueAt || '9999').localeCompare(b.data.dueAt || '9999') || a.name.localeCompare(b.name)))
const documents = computed(() => connected.value.filter(item => item.kind === 'document' && (item.data.fileId || item.data.documentType !== 'Link')))
const links = computed(() => connected.value.filter(item => item.kind === 'document' && item.data.documentType === 'Link' && !item.data.fileId))
const orderByName = items => [...items].sort((a, b) => a.name.localeCompare(b.name))
const visibleDocuments = computed(() => orderByName(documents.value).slice(0, showAllDocuments.value ? undefined : 4))
const visibleLinks = computed(() => orderByName(links.value).slice(0, showAllLinks.value ? undefined : 4))
let generation = 0

/** Use normal record saving, so the existing owner, access and revision rules apply. */
async function saveLink() {
  error.value = ''
  const url = safeUrl(linkUrl.value.trim())
  if (!linkName.value.trim() || !url) { error.value = 'Add a title and a complete http or https link.'; return }
  const parsed = new URL(url)
  if (parsed.username || parsed.password) { error.value = 'Use a link without an embedded username or password.'; return }
  const existing = connected.value.find(item => item.kind === 'document' && safeUrl(item.data.url) === url)
  if (existing) { emit('select', existing.id); return }
  const request = generation
  savingLink.value = true
  try {
    await props.save({ kind: 'document', name: linkName.value.trim(), status: 'active', priority: 'normal', roles: [], tags: [], visibility: 'workspace', allowedUserIds: [], data: { documentType: 'Link', url, relatedIds: [props.record.id] } })
    if (request === generation) { addingLink.value = false; linkName.value = ''; linkUrl.value = '' }
  } catch (failure) { if (request === generation && failure.name !== 'AbortError') error.value = failure.message }
  finally { if (request === generation) savingLink.value = false }
}

/** Resolve the linked file through its permission-checked endpoint before opening. */
async function openFile(record) {
  const request = generation
  try {
    const result = await api(`/files/${encodeURIComponent(record.data.fileId)}`)
    if (request !== generation) return
    const url = safeUrl(result.url || result.file?.url || result.downloadUrl || result.file?.downloadUrl)
    if (!url) throw new Error('This file is unavailable to your account.')
    window.open(url, '_blank', 'noopener,noreferrer')
  } catch (failure) { if (request === generation) emit('notify', failure.message, 'error') }
}

watch(() => props.record.id, () => { generation++; addingLink.value = false; error.value = ''; linkName.value = ''; linkUrl.value = ''; savingLink.value = false; showAllTasks.value = false; showAllDocuments.value = false; showAllLinks.value = false })
onBeforeUnmount(() => { generation++ })
</script>

<template>
  <section class="stakeholder-connected-work" aria-label="Stakeholder tasks, documents and links">
    <div class="drawer-section">
      <div class="section-line"><h3>Tasks <span>{{ tasks.length }}</span></h3><NcButton v-if="canEdit" size="small" variant="tertiary" @click="emit('create', 'task', record)"><template #icon><Icon name="plus" :size="16" /></template>Add task</NcButton></div>
      <div v-for="task in tasks.slice(0, showAllTasks ? undefined : 3)" :key="task.id" class="mini-task">
        <button :disabled="!canEdit || busy" class="task-check" :aria-label="`Complete ${task.name}`" @click="emit('toggle-task', task)"></button>
        <button class="unstyled text-left" @click="emit('select', task.id)"><strong>{{ task.name }}</strong><small :class="{ 'danger-text': overdue(task) }" :title="task.data.dueAt || 'No deadline'">{{ taskScheduleLabel(task.data.dueAt) }}</small><small :title="taskAssigneeLabel(task, members)" :aria-label="`Assigned to ${taskAssigneeLabel(task, members)}`">{{ taskAssigneeLabel(task, members, 2) }}</small></button>
      </div>
      <button v-if="tasks.length > 3" class="text-button" @click="showAllTasks = !showAllTasks">{{ showAllTasks ? 'Show fewer tasks' : `Show all ${tasks.length} tasks` }}</button>
      <p v-if="!tasks.length" class="muted">No open tasks linked. Add a task with its owner and deadline.</p>
    </div>

    <div class="drawer-section">
      <div class="section-line"><h3>Documents <span>{{ documents.length }}</span></h3><NcButton v-if="canEdit" size="small" variant="tertiary" @click="emit('create', 'document', record)"><template #icon><Icon name="plus" :size="16" /></template>Link document</NcButton></div>
      <article v-for="document in visibleDocuments" :key="document.id" class="stakeholder-resource">
        <button class="linked-record" @click="emit('select', document.id)"><Icon name="document" :size="18" /><span><strong>{{ document.name }}</strong><small>{{ document.data.documentType || 'Document' }}{{ document.data.expiresAt ? ` · Review ${dateLabel(document.data.expiresAt)}` : '' }}</small></span></button>
        <div class="stakeholder-resource-actions"><NcButton v-if="document.data.fileId" variant="tertiary" size="small" @click="openFile(document)">Open file</NcButton><a v-if="safeUrl(document.data.url)" :href="safeUrl(document.data.url)" target="_blank" rel="noopener noreferrer">Open link</a></div>
      </article>
      <button v-if="documents.length > 4" class="text-button" @click="showAllDocuments = !showAllDocuments">{{ showAllDocuments ? 'Show fewer documents' : `Show all ${documents.length} documents` }}</button>
      <p v-if="!documents.length" class="muted">Connect a Nextcloud file or an external document.</p>
    </div>

    <div class="drawer-section">
      <div class="section-line"><h3>Useful links <span>{{ links.length }}</span></h3><NcButton v-if="canEdit" size="small" variant="tertiary" :disabled="busy || savingLink" @click="addingLink = !addingLink"><template #icon><Icon name="plus" :size="16" /></template>Add link</NcButton></div>
      <article v-for="link in visibleLinks" :key="link.id" class="stakeholder-resource">
        <button class="linked-record" @click="emit('select', link.id)"><Icon name="link" :size="18" /><span><strong>{{ link.name }}</strong><small>{{ link.data.url }}</small></span></button>
        <div v-if="safeUrl(link.data.url)" class="stakeholder-resource-actions"><a :href="safeUrl(link.data.url)" target="_blank" rel="noopener noreferrer">Open link</a></div>
      </article>
      <button v-if="links.length > 4" class="text-button" @click="showAllLinks = !showAllLinks">{{ showAllLinks ? 'Show fewer links' : `Show all ${links.length} links` }}</button>
      <p v-if="!links.length && !addingLink" class="muted">Keep websites, portals and other useful references with this stakeholder.</p>
      <form v-if="addingLink" class="stakeholder-link-form" @submit.prevent="saveLink">
        <NcTextField v-model="linkName" label="Link title" maxlength="255" :disabled="busy || savingLink" required />
        <NcTextField v-model="linkUrl" label="Web address" type="url" placeholder="https://…" :disabled="busy || savingLink" required />
        <p v-if="error" class="danger-text" role="alert">{{ error }}</p>
        <div class="button-row wrap"><NcButton type="submit" size="small" variant="primary" :disabled="busy || savingLink">{{ savingLink ? 'Saving…' : 'Save link' }}</NcButton><NcButton size="small" variant="tertiary" :disabled="busy || savingLink" @click="addingLink = false">Cancel</NcButton></div>
      </form>
    </div>
    <p class="stakeholder-work-context">Shows explicitly linked work{{ record.kind === 'organization' ? ', including work attached through a project or a contact at this organisation' : ', including work attached through a project' }}. Linked files retain their Nextcloud permissions.</p>
  </section>
</template>

<style scoped>
.stakeholder-connected-work { margin-top: 12px; }
.stakeholder-connected-work .drawer-section { margin: 0; padding: 18px 0; border-top: 1px solid var(--line); }
.stakeholder-connected-work .section-line { gap: 8px; align-items: center; }
.stakeholder-connected-work h3 { font-size: 1rem; }
.stakeholder-connected-work h3 span { color: var(--muted); font-weight: 400; font-size: .875rem; margin-left: 4px; }
.stakeholder-resource { padding: 4px 0 10px; }
.stakeholder-resource .linked-record { width: 100%; padding: 6px 0; min-width: 0; }
.stakeholder-resource .linked-record > span { min-width: 0; }
.stakeholder-resource small { overflow-wrap: anywhere; }
.stakeholder-resource-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding-left: 28px; font-size: .875rem; }
.stakeholder-resource-actions a { display: inline-flex; min-height: 32px; align-items: center; color: var(--teal); }
.stakeholder-link-form { display: grid; gap: 10px; margin-top: 12px; }
.stakeholder-work-context { color: var(--muted); font-size: .8125rem; line-height: 1.5; margin: 0 0 16px; }
</style>
