<script setup>
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import DocumentMigrationSettings from './DocumentMigrationSettings.vue'
import { DOCUMENT_SECTIONS } from '../../../shared/document-workspaces.js'
import { documentWorkspaceSettings, hasDocumentWorkspaces, pickDocumentFolder, prepareDocumentFolders, previewDocumentFolders, saveDocumentWorkspaceSettings } from '../../lib/documents/api.js'
import { cleanDocumentSubpath, documentPathPreview, documentUrl } from '../../lib/documents/model.js'
import { connectDocumentFolders, documentFolderDestination, documentFolderStatus } from '../../lib/documents/folder-setup.js'
import '../../styles/document-workspaces.css'

const props = defineProps({ canManage: Boolean, busy: Boolean, workspaceId: String })
const emit = defineEmits(['notify', 'changed'])
const native = hasDocumentWorkspaces(); const id = useId()
const result = ref(null); const error = ref(''); const loading = ref(false); const saving = ref(false); const picking = ref(false)
const editing = ref(''); const selected = ref(null); const subpath = ref(''); const openingRevision = ref(null); const draftError = ref('')
const setupMode = ref('together'); const parent = ref(null); const plan = ref(null); const setupError = ref(''); const previewing = ref(false)
const accessMessage = ref(''); const checkedSection = ref('')
let controller; let previewController; let generation = 0; let session = 0; let setupSession = 0
const sections = computed(() => Object.entries(DOCUMENT_SECTIONS).map(([key, value]) => ({ key, ...value, ...(result.value?.sections?.find(section => section.key === key) || {}) })))
const missing = computed(() => sections.value.filter(section => !section.configured))
const canConfigure = computed(() => props.canManage && result.value?.canConfigure && native)
const disabled = computed(() => props.busy || saving.value || picking.value || loading.value || previewing.value)
const preview = computed(() => selected.value ? documentPathPreview(selected.value, subpath.value.trim()) : '')
const setupButton = computed(() => plan.value?.sections.some(section => section.action === 'create') ? 'Create and connect folders' : 'Connect existing folders')
const setupLabels = { create: 'Will create', reuse: 'Will reuse existing folder', keep: 'Current connection kept', blocked: 'Needs attention' }

/** Reading settings and testing access never create folders; old paths disappear on failure or a switch. */
async function load(sectionKey = '') {
  controller?.abort(); const token = ++generation
  if (!native) return
  resetSetup(); controller = new AbortController(); loading.value = true; error.value = ''; result.value = null
  accessMessage.value = ''; checkedSection.value = ''
  try {
    const response = await documentWorkspaceSettings(controller.signal)
    if (token !== generation) return
    result.value = response
    if (sectionKey) {
      checkedSection.value = sectionKey
      accessMessage.value = `Access checked: ${documentFolderStatus(response.sections.find(section => section.key === sectionKey)).detail}`
    }
  } catch (failure) { if (token === generation && failure.name !== 'AbortError') error.value = failure.message }
  finally { if (token === generation) loading.value = false }
}
/** Discard unsaved choices and invalidate any late picker response. */
function closeEditor() { editing.value = ''; selected.value = null; subpath.value = ''; draftError.value = ''; openingRevision.value = null; picking.value = false; session++ }
/** A workspace or destination change invalidates the previous read-only setup preview. */
function resetSetup() { previewController?.abort(); setupSession++; parent.value = null; plan.value = null; setupError.value = ''; previewing.value = false; picking.value = false }
/** Edit one current binding without altering the others. */
function edit(section) {
  if (!canConfigure.value || disabled.value) return
  resetSetup(); session++; editing.value = section.key; selected.value = section.root ? { ...section.root } : null
  subpath.value = section.subpath || ''; openingRevision.value = result.value.revision; draftError.value = ''
  if (!section.configured) choose()
}
/** Choosing a different destination clears the former folder's optional relative path. */
async function choose() {
  if (!canConfigure.value || disabled.value) return
  const token = session; picking.value = true; draftError.value = ''
  try {
    const folder = await pickDocumentFolder()
    if (token === session && folder) { selected.value = folder; subpath.value = '' }
  } catch (failure) { if (token === session) draftError.value = failure.message }
  finally { if (token === session) picking.value = false }
}

/** Selection opens the real Files picker; only the later confirmation may create folders. */
async function chooseParent() {
  if (!canConfigure.value || disabled.value || editing.value) return
  const token = ++setupSession; picking.value = true; setupError.value = ''
  try {
    const folder = await pickDocumentFolder()
    if (token !== setupSession || !folder) return
    parent.value = folder; plan.value = null; picking.value = false
    await previewParent()
  } catch (failure) { if (token === setupSession) setupError.value = failure.message }
  finally { if (token === setupSession) picking.value = false }
}
/** Recheck the parent's actual Files access and all pending destinations without writing. */
async function previewParent() {
  if (!canConfigure.value || !parent.value || disabled.value) return
  const token = setupSession; previewController?.abort(); previewController = new AbortController()
  previewing.value = true; setupError.value = ''; plan.value = null
  try {
    const response = await previewDocumentFolders({ revision: result.value.revision, folderId: parent.value.id }, previewController.signal)
    if (token === setupSession) { plan.value = response; parent.value = response.parent }
  } catch (failure) { if (token === setupSession && failure.name !== 'AbortError') setupError.value = failure.message }
  finally { if (token === setupSession) previewing.value = false }
}
/** Existing connections use their saved destination, even when it is outside the chosen parent. */
function plannedPath(item) {
  return item.action === 'keep' ? documentFolderDestination(sections.value.find(section => section.key === item.key)) || 'Existing connection is kept' : item.path
}

/** Keep every existing connection; confirm success only after a fresh settings read verifies the saved folders. */
async function prepareAll() {
  if (!canConfigure.value || disabled.value || !plan.value?.canPrepare) return
  const token = setupSession; saving.value = true; setupError.value = ''
  try {
    const saved = await connectDocumentFolders(plan.value, { prepare: prepareDocumentFolders, readSettings: documentWorkspaceSettings, isCurrent: () => token === setupSession })
    if (!saved) return
    result.value = saved.settings; resetSetup(); emit('changed')
    emit('notify', `${saved.created + saved.reused} folder connections verified.${saved.kept ? ` ${saved.kept} existing ${saved.kept === 1 ? 'connection was' : 'connections were'} kept.` : ''}`)
  } catch (failure) {
    if (token !== setupSession) return
    if (failure.settings) result.value = failure.settings
    plan.value = null
    setupError.value = `${failure.message} Refresh connections or check the preview again before retrying.`
  } finally { saving.value = false }
}

/** An individual change is deliberate and only changes future record-folder bindings. */
async function submit(disconnect = false) {
  if (!canConfigure.value || disabled.value) return
  draftError.value = ''; const token = session
  try {
    if (!disconnect && !selected.value?.id) throw new Error('Choose an existing folder in Nextcloud first.')
    const body = { revision: openingRevision.value, section: editing.value, folderId: disconnect ? null : selected.value.id, subpath: disconnect ? '' : cleanDocumentSubpath(subpath.value) }
    saving.value = true
    const response = await saveDocumentWorkspaceSettings(body)
    if (token !== session) return
    result.value = response; closeEditor(); resetSetup(); emit('changed')
    emit('notify', disconnect ? 'Section disconnected for new records. Existing record folders are kept.' : 'Folder connection saved. Existing record folders stay connected where they are.')
  } catch (failure) {
    if (token === session) draftError.value = failure.message + (failure.status === 409 ? ' Close this editor and refresh to load the latest settings. Your changes have not been saved.' : '')
  } finally { saving.value = false }
}
watch(() => props.workspaceId, () => { closeEditor(); resetSetup(); accessMessage.value = ''; load() }, { immediate: true })
watch(() => props.canManage, value => { if (!value) { closeEditor(); resetSetup() } })
watch(setupMode, () => resetSetup())
onBeforeUnmount(() => { controller?.abort(); previewController?.abort(); generation++; session++; setupSession++ })
</script>

<template>
  <details class="settings-disclosure document-folder-settings" open>
    <summary><span>Document folders</span><small>Choose where each section keeps its files</small></summary>
    <section class="settings-card">
      <header class="document-section-heading"><div><h2>Connect your Nextcloud folders</h2><p class="document-hint">Each record gets its own folder when you first upload a document or save its information.</p></div><NcButton v-if="native" variant="tertiary" size="small" :disabled="disabled || !!editing" aria-label="Refresh document folder connections" @click="load()"><template #icon><Icon name="refresh" :size="18" /></template></NcButton></header>
      <p v-if="!native" class="document-notice">Document folders are available when Workspace runs inside Nextcloud. This standalone review does not create or upload files.</p>
      <p v-else-if="loading" class="document-hint" role="status">Checking connected folders…</p>
      <div v-else-if="error" class="message error" role="alert"><p>{{ error }}</p><NcButton variant="secondary" size="small" @click="load()">Try again</NcButton></div>
      <template v-else-if="result">
        <p v-if="!canConfigure" class="document-hint">A workspace manager can change these folder connections.</p>
        <div v-if="setupError" class="message error" role="alert"><p>{{ setupError }}</p><NcButton variant="secondary" size="small" :disabled="disabled || !!editing" @click="load()">Refresh connections</NcButton></div>
        <div v-if="canConfigure && missing.length" class="folder-setup">
          <fieldset class="folder-setup-mode" :disabled="disabled || !!editing">
            <legend>How would you like to organise documents?</legend>
            <label><input v-model="setupMode" :name="`${id}-folder-mode`" type="radio" value="together" /><span>One parent folder <small>Recommended</small></span></label>
            <label><input v-model="setupMode" :name="`${id}-folder-mode`" type="radio" value="separate" /><span>Choose folders separately</span></label>
          </fieldset>
          <div v-if="setupMode === 'together'" class="folder-setup-content">
            <p class="document-hint">Choose one parent folder. Preview the section folders below, then create or connect them together. Any existing connections are kept.</p>
            <div class="document-root-selection"><span>{{ parent?.path || parent?.name || 'Choose a folder your team can already access' }}</span><NcButton variant="secondary" :disabled="disabled || !!editing" @click="chooseParent"><template #icon><Icon name="folder" :size="18" /></template>{{ picking && !editing ? 'Choosing…' : parent ? 'Change parent folder' : 'Choose parent folder' }}</NcButton></div>
            <p v-if="previewing" class="document-hint" role="status">Checking destinations in Nextcloud…</p>
            <ul v-if="plan" class="folder-setup-preview" aria-label="Folder setup preview">
              <li v-for="item in plan.sections" :key="item.key" :class="{ 'folder-preview-blocked': item.action === 'blocked' }"><div><strong>{{ item.label }}</strong><span>{{ plannedPath(item) }}</span><small v-if="item.reason">{{ item.reason }}</small></div><span class="folder-preview-action">{{ setupLabels[item.action] }}</span></li>
            </ul>
            <p v-if="plan?.sections.some(item => item.action === 'reuse')" class="document-hint">Existing folders and their contents will be reused without moving or replacing files.</p>
            <div v-if="parent" class="document-actions"><NcButton v-if="plan" variant="primary" :disabled="disabled || !!editing || !plan.canPrepare" @click="prepareAll">{{ saving ? 'Preparing and checking folders…' : setupButton }}</NcButton><NcButton v-else-if="!previewing" variant="secondary" :disabled="disabled || !!editing" @click="previewParent">Check preview again</NcButton></div>
          </div>
          <p v-else class="document-hint">Use “Connect folder” below to choose an existing destination for each section.</p>
        </div>
        <div class="document-section-settings-list">
          <article v-for="section in sections" :key="section.key" class="document-section-setting">
            <header><div><h3>{{ section.label }}</h3><span class="folder-connection-status" :class="`folder-status-${documentFolderStatus(section).state}`">{{ documentFolderStatus(section).label }}</span><p v-if="documentFolderDestination(section)" class="document-setting-path">{{ documentFolderDestination(section) }}</p><p v-else-if="section.status === 'unavailable'" class="document-hint">The saved destination is not accessible to your account.</p></div><NcButton v-if="canConfigure && editing !== section.key" variant="secondary" size="small" :disabled="disabled || !!editing" @click="edit(section)">{{ section.configured ? 'Change' : 'Connect folder' }}</NcButton></header>
            <p v-if="section.configured && section.status !== 'unavailable' && (!section.canWrite || !section.destinationExists)" class="document-hint">{{ documentFolderStatus(section).detail }}</p>
            <div v-if="editing !== section.key && section.configured" class="folder-connection-actions"><NcButton variant="tertiary" size="small" :disabled="disabled || !!editing" :aria-label="`Test ${section.label} folder access`" @click="load(section.key)">Test access</NcButton><a v-if="documentUrl(section.destination?.url || section.root?.url)" :href="documentUrl(section.destination?.url || section.root?.url)" target="_blank" rel="noopener noreferrer" class="document-open-folder">{{ section.destinationExists ? 'Open folder' : 'Open parent folder' }} <Icon name="arrow" :size="14" /></a></div>
            <p v-if="checkedSection === section.key && accessMessage" class="folder-access-result" role="status">{{ accessMessage }}</p>
            <form v-if="editing === section.key" class="document-root-editor" @submit.prevent="submit()">
              <p v-if="draftError" class="message error" role="alert">{{ draftError }}</p>
              <div class="document-root-selection"><span>{{ selected?.path || selected?.name || 'Choose an existing destination in Nextcloud Files' }}</span><NcButton variant="secondary" :disabled="disabled" @click="choose"><template #icon><Icon name="folder" :size="18" /></template>{{ picking ? 'Choosing…' : selected ? 'Choose another folder' : 'Choose folder' }}</NcButton></div>
              <details class="folder-path-options" :open="!!subpath"><summary>Advanced: use a subfolder path</summary><label class="field field-control" :for="`${id}-folder-subpath`"><span>Subfolder path <small>Optional</small></span><input :id="`${id}-folder-subpath`" v-model="subpath" :disabled="disabled" maxlength="500" placeholder="Documents/Funding" /><small>Relative to the chosen folder. Missing subfolders are created with the first document.</small></label></details>
              <p v-if="preview" class="document-path-preview"><span>Future record folder</span><code>{{ preview }}</code></p>
              <p v-if="section.configured" class="document-hint">Changing or disconnecting this destination affects new record folders. Existing folders stay where they are and remain connected.</p>
              <div class="document-actions"><NcButton variant="primary" type="submit" :disabled="disabled || !selected">{{ saving ? 'Saving…' : 'Save folder connection' }}</NcButton><NcButton variant="secondary" :disabled="disabled" @click="closeEditor">Cancel</NcButton><NcButton v-if="section.configured" variant="tertiary" :disabled="disabled" @click="submit(true)">Disconnect for new records</NcButton></div>
            </form>
          </article>
        </div>
        <DocumentMigrationSettings v-if="canConfigure" :revision="result.revision" :disabled="disabled || !!editing" :workspace-id="workspaceId" @changed="load(); emit('changed')" @notify="emit('notify', $event)" />
        <p class="document-permissions-note"><Icon name="shield" :size="16" /><span>{{ result.permissionsNote || 'Files access follows Nextcloud folder sharing. Workspace membership does not automatically grant access to these folders.' }}</span></p>
      </template>
    </section>
  </details>
</template>

<style scoped>
.folder-setup { margin: 20px 0; padding: 18px; border: 1px solid var(--doc-border); border-radius: var(--border-radius-large, 12px); background: var(--doc-background); }
.folder-setup-mode { display: flex; flex-wrap: wrap; gap: 12px 24px; padding: 0; border: 0; margin: 0; }
.folder-setup-mode legend { margin-bottom: 12px; font-size: 15px; font-weight: 600; }
.folder-setup-mode label { display: flex; gap: 8px; align-items: center; cursor: pointer; }
.folder-setup-mode input { margin: 0; width: 18px; height: 18px; min-height: 18px; accent-color: var(--color-primary-element, #0082c9); }
.folder-setup-mode small { display: block; color: var(--doc-muted); font-size: 12px; }
.folder-setup-content { display: grid; gap: 14px; margin-top: 16px; }
.folder-setup-content > p, .folder-setup > .document-hint { margin: 0; }
.folder-setup > .document-hint { margin-top: 12px; }
.folder-setup-preview { list-style: none; padding: 0; margin: 0; border: 1px solid var(--doc-border); border-radius: var(--border-radius, 8px); background: var(--color-main-background, #fff); overflow: hidden; }
.folder-setup-preview li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px; }
.folder-setup-preview li + li { border-top: 1px solid var(--doc-border); }
.folder-setup-preview li > div { display: grid; gap: 3px; min-width: 0; }
.folder-setup-preview strong { font-size: 14px; }
.folder-setup-preview li > div > span, .folder-setup-preview small { font-size: 13px; overflow-wrap: anywhere; color: var(--doc-muted); }
.folder-preview-action { flex-shrink: 0; font-size: 12px; font-weight: 600; }
.folder-preview-blocked .folder-preview-action { color: var(--color-error, #b42318); }
.folder-connection-status { display: inline-block; font-size: 12px; line-height: 1.5; font-weight: 600; margin-top: 5px; }
.folder-status-ready { color: var(--color-success-text, #197b35); }
.folder-status-error { color: var(--color-error, #b42318); }
.folder-status-empty, .folder-status-pending, .folder-status-warning { color: var(--doc-muted); }
.folder-connection-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.folder-access-result { font-size: 13px; line-height: 1.5; margin: 8px 0 0; }
.folder-path-options { padding-top: 4px; }
.folder-path-options > summary { cursor: pointer; font-size: 13px; color: var(--doc-muted); }
.folder-path-options .field { margin-top: 12px; }
@media (max-width: 600px) {
  .folder-setup { padding: 14px; }
  .folder-setup-preview li { align-items: flex-start; flex-direction: column; gap: 6px; }
  .document-root-selection { align-items: flex-start; flex-direction: column; }
}
</style>
