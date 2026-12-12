<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import DocumentCategoryList from './DocumentCategoryList.vue'
import DocumentChecklistEditor from './DocumentChecklistEditor.vue'
import DocumentReadiness from './DocumentReadiness.vue'
import DocumentWorkflowState from './DocumentWorkflowState.vue'
import { evaluateDocumentChecklist } from '../../../shared/document-workspaces.js'
import { copyDocumentFile, downloadDocumentManifest, hasDocumentWorkspaces, pickDocumentFile, recordDocumentWorkspace, reviewDocumentRequirement, saveDocumentBrief, uploadDocumentFile } from '../../lib/documents/api.js'
import { documentCategories, documentReviewPayload, documentUrl, recordWithDocumentWorkflow, DOCUMENT_STATUS_LABELS } from '../../lib/documents/model.js'
import '../../styles/document-workspaces.css'

const props = defineProps({ record: { type: Object, required: true }, records: Array, canEdit: Boolean, busy: Boolean, save: Function, active: { type: Boolean, default: true } })
const emit = defineEmits(['notify', 'changed', 'select', 'settings'])
const native = hasDocumentWorkspaces()
const expanded = ref(false); const result = ref(null); const loading = ref(false); const loadError = ref(''); const actionError = ref('')
const operation = ref(''); const warning = ref(''); const category = ref('proposal'); const fileInput = ref(null); const uploadTarget = ref(null)
const editing = ref(null); const editorFiles = ref([]); const editorSession = ref(0); const localRecord = ref(null); const showAll = ref(false)
let controller; let generation = 0; let context = 0; let timer
const currentRecord = computed(() => localRecord.value?.id === props.record.id && localRecord.value.revision >= props.record.revision ? localRecord.value : props.record)
const checklist = computed(() => result.value?.checklist || currentRecord.value.data?.documentChecklist || [])
const progress = computed(() => result.value?.progress || evaluateDocumentChecklist(checklist.value, [], { accessible: false, complete: false }))
const rows = computed(() => showAll.value ? progress.value.rows : progress.value.rows.slice(0, 6))
const categories = computed(() => documentCategories.map(item => ({ ...item, files: [], ...(result.value?.categories?.find(value => value.key === item.key) || {}) })))
const disabled = computed(() => props.busy || loading.value || !!operation.value)
const canEditChecklist = computed(() => props.canEdit && typeof props.save === 'function')
const filesWritable = computed(() => native && props.canEdit && result.value?.canWrite)
const selectedWritable = computed(() => filesWritable.value && categories.value.find(item => item.key === category.value)?.canUpload !== false)
const recordInSync = computed(() => !result.value || Number(result.value.recordRevision) === Number(currentRecord.value.revision))
const filesCount = computed(() => result.value?.files?.length || 0)
const visible = () => props.active && expanded.value && !document.hidden

/** A hidden or switched record never retains the previous record's private file listing. */
function cancelRead(clear = true) { controller?.abort(); generation++; loading.value = false; if (clear) result.value = null }
async function load() {
  if (operation.value || editing.value) return
  // Preserve expanded sections during an ordinary refresh; switches and failures clear data.
  cancelRead(false)
  if (!native || !visible()) { result.value = null; return }
  const token = generation; controller = new AbortController(); loading.value = true; loadError.value = ''
  try {
    const response = await recordDocumentWorkspace(props.record.id, controller.signal)
    if (token !== generation) return
    result.value = response
    window.dispatchEvent(new CustomEvent('vansor-documents-checked', { detail: { recordId: props.record.id } }))
    if (Number(response.recordRevision) !== Number(currentRecord.value.revision)) emit('changed')
  } catch (failure) { if (token === generation && failure.name !== 'AbortError') { result.value = null; loadError.value = failure.message } }
  finally { if (token === generation) loading.value = false }
}
function accept(response) {
  if (response.record) localRecord.value = response.record
  result.value = response.workspace || null
  if (response.warning) warning.value = response.warning
  emit('changed', response.record)
}

/** Writes capture one record context; a delayed response cannot populate another record. */
async function perform(label, task, success = '') {
  if (disabled.value || !visible()) return
  const token = context; const record = currentRecord.value
  cancelRead(false); operation.value = label; actionError.value = ''; warning.value = ''
  try {
    const response = await task(record)
    if (token !== context || !visible()) return
    if (response?.workspace || response?.record) accept(response)
    if (success) emit('notify', success)
  } catch (failure) {
    if (token !== context) return
    result.value = null; actionError.value = failure.message + (failure.status === 409 ? ' Refresh this record before trying again.' : '')
  } finally { if (token === context) operation.value = '' }
}
function editChecklist() {
  if (!canEditChecklist.value || disabled.value || !recordInSync.value) return
  editing.value = JSON.parse(JSON.stringify(currentRecord.value))
  editorFiles.value = JSON.parse(JSON.stringify(result.value?.files || [])); editorSession.value++
}
async function checklistSaved(record) {
  editing.value = null; editorFiles.value = []
  if (record) localRecord.value = record
  emit('changed', record); emit('notify', 'Document checklist saved.'); await load()
}
async function chooseUpload(item = null) {
  if (disabled.value || !filesWritable.value || !visible()) return
  if (item && categories.value.find(value => value.key === item.category)?.canUpload === false) return
  if (item) category.value = item.category
  const selection = { recordId: currentRecord.value.id, context, category: category.value,
    ...(item ? { checklistItemId: item.id, revision: currentRecord.value.revision } : {}) }
  uploadTarget.value = selection
  await nextTick()
  if (uploadTarget.value?.context === context && selection.recordId === currentRecord.value.id && visible()) fileInput.value?.click()
}

/** A visible sequential queue reports partial success; existing Files entries are preserved. */
async function upload(event) {
  const files = Array.from(event.target.files || []); event.target.value = ''
  const selection = uploadTarget.value; uploadTarget.value = null
  if (!files.length || !selection || selection.context !== context || selection.recordId !== currentRecord.value.id || !visible() || disabled.value || !filesWritable.value) return
  if (categories.value.find(value => value.key === selection.category)?.canUpload === false) return
  if (files.length > 50) { actionError.value = 'Choose up to 50 files in one upload.'; return }
  const target = selection.checklistItemId ? { checklistItemId: selection.checklistItemId, revision: selection.revision } : {}
  const token = context; const id = selection.recordId; const chosenCategory = selection.category
  cancelRead(false); actionError.value = ''; warning.value = ''; let completed = 0; const failures = []
  operation.value = `Uploading 1 of ${files.length}…`
  for (const [index, file] of files.entries()) {
    if (token !== context || !visible() || !props.canEdit) break
    operation.value = `Uploading ${index + 1} of ${files.length}…`
    try {
      const response = await uploadDocumentFile(id, chosenCategory, file, target)
      if (target.checklistItemId && response.record) target.revision = response.record.revision
      completed++
      if (token === context && visible()) accept(response)
    } catch (failure) {
      failures.push(`${file.name}: ${failure.message}`)
      if (token === context) result.value = null
      if ([401, 403, 404, 409].includes(failure.status)) break
    }
  }
  if (token !== context) return
  operation.value = ''
  if (completed) emit('notify', `${completed} ${completed === 1 ? 'document uploaded' : 'documents uploaded'}. Existing files were kept.`)
  if (failures.length) { actionError.value = `${completed} of ${files.length} uploaded. ${failures.join(' ')}`; await load() }
}
async function copy() {
  if (!selectedWritable.value) return
  const chosenCategory = category.value
  await perform('Choosing a file…', async record => {
    const file = await pickDocumentFile()
    if (!file || record.id !== props.record.id || !props.canEdit || !visible()) return null
    operation.value = 'Copying file…'
    return copyDocumentFile(record.id, chosenCategory, file.id)
  })
}
function review(item, reviewed) {
  if (!props.canEdit || !recordInSync.value) return
  const expected = documentReviewPayload(currentRecord.value, item, reviewed)
  perform(reviewed ? 'Saving review…' : 'Clearing review…', record => reviewDocumentRequirement(record.id, expected), reviewed ? 'Current file versions marked as reviewed.' : 'Document review cleared.')
}
/** Progress is a revision-checked record edit independent of Files access and review. */
async function setWorkflow(item, workflowState) {
  if (!canEditChecklist.value || !recordInSync.value || disabled.value) return
  await perform('Saving preparation progress…', async record => ({ record: await props.save(recordWithDocumentWorkflow(record, item.id, workflowState)) }), 'Preparation progress saved.')
  await load()
}
function brief() {
  if (!filesWritable.value || !recordInSync.value) return
  perform('Saving record information…', record => saveDocumentBrief(record.id, record.revision), 'Record information saved in Nextcloud Files.')
}
function manifest() { perform('Preparing manifest…', record => downloadDocumentManifest(record.id), 'Document manifest downloaded.') }
function visibilityChanged() { if (document.hidden) cancelRead(); else if (visible()) load() }
/** Explicit page navigation opens the same lazy panel as its native disclosure. */
function reveal() { expanded.value = true }
defineExpose({ reveal })

watch(() => props.record.id, () => { context++; cancelRead(); expanded.value = false; localRecord.value = null; editing.value = null; editorFiles.value = []; uploadTarget.value = null; operation.value = ''; warning.value = ''; actionError.value = ''; loadError.value = ''; category.value = 'proposal'; showAll.value = false })
watch(() => [props.active, expanded.value, props.record.revision], () => { if (!props.active || !expanded.value) cancelRead(); else load() })
watch(() => props.canEdit, value => { if (!value) { editing.value = null; editorFiles.value = [] } })
onMounted(() => { document.addEventListener('visibilitychange', visibilityChanged); timer = setInterval(() => { if (visible() && !disabled.value && !editing.value) load() }, 60000) })
onBeforeUnmount(() => { context++; cancelRead(); clearInterval(timer); document.removeEventListener('visibilitychange', visibilityChanged) })
</script>

<template>
  <details class="document-workspace-panel" :open="expanded" @toggle="expanded = $event.target.open">
    <summary class="document-workspace-heading"><Icon name="folder" :size="20" /><span><strong>Documents & checklist</strong><small>{{ checklist.length ? `${checklist.length} requirements · files and review` : 'Keep the files and preparation together' }}</small></span><Icon name="chevron" :size="18" /></summary>
    <div v-if="expanded" class="document-workspace-content">
      <header class="document-section-heading"><p class="document-hint">Upload the documents, check what is missing, then review the files.</p><NcButton v-if="native" variant="tertiary" size="small" :disabled="disabled || !!editing" aria-label="Refresh actual folder contents" @click="load"><template #icon><Icon name="refresh" :size="18" /></template></NcButton></header>
      <p v-if="!native" class="document-notice">Files are only available inside Nextcloud. You can prepare a checklist here; folders and uploads are not simulated.</p>
      <p v-if="record.visibility === 'restricted'" class="document-notice"><Icon name="shield" :size="18" />This record is restricted. Its Files folder has separate permissions: people with folder access can read uploaded documents and any saved record information.</p>
      <p v-if="loading" class="document-hint" role="status">Checking actual folder contents…</p>
      <div v-if="loadError" class="message error" role="alert"><p>{{ loadError }}</p><NcButton variant="secondary" size="small" :disabled="disabled" @click="load">Try again</NcButton></div>
      <p v-if="actionError" class="message error" role="alert">{{ actionError }}</p>
      <p v-if="warning" class="document-notice" role="status">{{ warning }}</p>
      <div v-if="result?.status === 'not-configured'" class="document-empty-state"><Icon name="folder" :size="28" /><div><h4>Connect this section to Files</h4><p>Choose a shared root folder once. Each record will keep its documents in its own folder.</p><NcButton variant="secondary" size="small" @click="emit('settings')">Open document folder settings</NcButton></div></div>
      <p v-else-if="result?.status === 'unavailable'" class="document-notice">The connected folder is unavailable to you. Open Nextcloud Files or ask its owner to check access. Your checklist is kept.</p>
      <template v-if="result?.accessible">
        <div class="document-folder-location"><Icon name="folder" :size="17" /><a v-if="documentUrl(result.folder?.url)" :href="documentUrl(result.folder.url)" target="_blank" rel="noopener noreferrer">Open this record's folder <Icon name="arrow" :size="14" /></a><span v-else>Folders are created with the first file or saved brief.</span></div>
        <div v-if="filesWritable" class="document-upload-controls"><label><span>Upload to</span><select v-model="category" :disabled="disabled"><option v-for="item in categories" :key="item.key" :value="item.key">{{ item.label }}</option></select></label><div class="document-actions"><NcButton variant="primary" :disabled="disabled || !selectedWritable" @click="chooseUpload()"><template #icon><Icon name="upload" :size="17" /></template>Upload documents</NcButton><NcButton variant="secondary" :disabled="disabled || !selectedWritable" @click="copy">Copy from Files</NcButton></div></div>
        <p v-if="filesWritable && !selectedWritable" class="document-hint">You do not have permission to add files to this category folder.</p>
        <p v-else-if="canEdit && !result.canWrite" class="document-hint">You can view these files. The folder owner can grant permission to add documents.</p>
        <p v-if="operation" class="document-operation" role="status">{{ operation }}</p>
        <details v-if="result.initialized" class="document-files-disclosure"><summary>Files in this workspace <span>{{ filesCount }}{{ result.complete === false ? '+' : '' }}</span></summary><DocumentCategoryList :categories="categories" /><p class="document-hint">Refresh also finds files added directly in Nextcloud Files.</p></details>
      </template>
      <section class="document-checklist-section" aria-label="Document checklist">
        <header class="document-section-heading"><h4>Preparation checklist</h4><NcButton v-if="canEditChecklist" variant="secondary" size="small" :disabled="disabled || !recordInSync" @click="editChecklist">{{ checklist.length ? 'Edit checklist' : 'Add checklist' }}</NcButton></header>
        <DocumentReadiness :progress="progress" :status="loading ? 'checking' : result?.status || ''" />
        <p v-if="!recordInSync" class="document-hint" role="status">This record has changed. Its latest details are being refreshed before you can edit or review it.</p>
        <ol v-if="checklist.length" class="document-requirements-list">
          <li v-for="item in rows" :key="item.id" class="document-requirement" :class="item.status">
            <header><span class="document-requirement-icon"><Icon :name="item.reviewed ? 'check' : item.present ? 'document' : 'clock'" :size="17" /></span><div><h5>{{ item.label }} <small v-if="!item.required">Optional</small></h5><p>{{ documentCategories.find(value => value.key === item.category)?.label }}<template v-if="item.expectedFileName && !item.fileIds.length"> · {{ item.expectedFileName }}</template></p></div><span class="document-status-label" :class="item.status">{{ DOCUMENT_STATUS_LABELS[item.status] }}</span></header>
            <DocumentWorkflowState :model-value="item.workflowState || 'untouched'" :label="`Preparation state for ${item.label}`" :readonly="!canEditChecklist" :disabled="disabled || !recordInSync || !!editing" @update:model-value="setWorkflow(item, $event)" />
            <p v-if="item.status === 'unlinked'" class="document-hint">Add a file here, or set the expected filename in the checklist.</p>
            <div v-if="item.files?.length" class="document-requirement-links"><template v-for="file in item.files" :key="file.id"><a v-if="documentUrl(file.url)" :href="documentUrl(file.url)" target="_blank" rel="noopener noreferrer">{{ file.name }} <Icon name="arrow" :size="12" /></a><span v-else>{{ file.name }}</span></template></div>
            <details v-if="item.notes" class="document-requirement-notes"><summary>Instructions</summary><p>{{ item.notes }}</p></details>
            <div v-if="canEdit && recordInSync && result?.accessible" class="document-actions">
              <NcButton v-if="item.present && !item.reviewed" variant="secondary" size="small" :disabled="disabled || !progress.known" @click="review(item, true)">Mark reviewed</NcButton>
              <NcButton v-else-if="item.reviewed" variant="tertiary" size="small" :disabled="disabled" @click="review(item, false)">Review again</NcButton>
              <NcButton v-if="!item.present && filesWritable && categories.find(value => value.key === item.category)?.canUpload !== false" variant="tertiary" size="small" :disabled="disabled" @click="chooseUpload(item)"><template #icon><Icon name="upload" :size="15" /></template>Add file</NcButton>
            </div>
          </li>
        </ol>
        <NcButton v-if="checklist.length > 6" variant="tertiary" size="small" @click="showAll = !showAll">{{ showAll ? 'Show fewer requirements' : `Show all ${checklist.length} requirements` }}</NcButton>
        <p v-if="checklist.length" class="document-hint">White: not started · Yellow: underway · Green: done · Red: cannot be done. Preparation progress is saved separately from file presence and review. Open files before marking them reviewed; a changed file needs a fresh review.</p>
      </section>
      <details v-if="native && result?.accessible" class="document-advanced"><summary>Record information & agent handoff</summary><p class="document-hint">Save a readable brief and a structured manifest beside the document folders. This explicit action creates the folders if needed. Refresh the saved information after editing the record.</p><div class="document-actions"><NcButton v-if="filesWritable" variant="secondary" size="small" :disabled="disabled || !recordInSync" @click="brief">Save record information</NcButton><NcButton variant="tertiary" size="small" :disabled="disabled" @click="manifest"><template #icon><Icon name="download" :size="16" /></template>Download current manifest</NcButton></div><p v-if="result.folder?.path" class="document-setting-path">{{ result.folder.path }}</p><p class="document-hint">The manifest includes stable record and file IDs, current requirements and review status. Downloading it does not create folders.</p></details>
      <p v-if="native && result" class="document-permissions-note"><Icon name="shield" :size="15" /><span>{{ result.permissionsNote || 'Files follow Nextcloud sharing permissions. Workspace membership does not automatically grant folder access.' }}</span></p>
      <input ref="fileInput" class="document-hidden-input" type="file" :multiple="!uploadTarget?.checklistItemId" tabindex="-1" aria-hidden="true" @change="upload" />
    </div>
  </details>
  <DocumentChecklistEditor v-if="editing && canEditChecklist" :key="editorSession" :record="editing" :files="editorFiles" :busy="busy" :save="save" @close="editing = null; editorFiles = []" @saved="checklistSaved" />
</template>
