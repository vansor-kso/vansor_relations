<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { DOCUMENT_SECTIONS } from '../../../shared/document-workspaces.js'
import { documentWorkspaceSettings, hasDocumentWorkspaces, pickDocumentFolder, saveDocumentWorkspaceSettings } from '../../lib/documents/api.js'
import { cleanDocumentSubpath, documentPathPreview, documentUrl } from '../../lib/documents/model.js'
import '../../styles/document-workspaces.css'

const props = defineProps({ canManage: Boolean, busy: Boolean, workspaceId: String })
const emit = defineEmits(['notify', 'changed'])
const native = hasDocumentWorkspaces()
const result = ref(null); const error = ref(''); const loading = ref(false); const saving = ref(false); const picking = ref(false)
const editing = ref(''); const selected = ref(null); const subpath = ref(''); const openingRevision = ref(null); const draftError = ref('')
let controller; let generation = 0; let session = 0
const sections = computed(() => Object.entries(DOCUMENT_SECTIONS).map(([key, value]) => ({ key, ...value, ...(result.value?.sections?.find(section => section.key === key) || {}) })))
const canConfigure = computed(() => props.canManage && result.value?.canConfigure && native)
const disabled = computed(() => props.busy || saving.value || picking.value || loading.value)
const preview = computed(() => selected.value ? documentPathPreview(selected.value, subpath.value.trim()) : '')

/** Reading settings never creates a folder; stale paths are removed on failure or a switch. */
async function load() {
  controller?.abort(); const token = ++generation
  if (!native) return
  controller = new AbortController(); loading.value = true; error.value = ''; result.value = null
  try { const response = await documentWorkspaceSettings(controller.signal); if (token === generation) result.value = response }
  catch (failure) { if (token === generation && failure.name !== 'AbortError') { result.value = null; error.value = failure.message } }
  finally { if (token === generation) loading.value = false }
}
function closeEditor() { editing.value = ''; selected.value = null; subpath.value = ''; draftError.value = ''; openingRevision.value = null; picking.value = false; session++ }
function edit(section) {
  if (!canConfigure.value || disabled.value) return
  session++; editing.value = section.key; selected.value = section.root ? { ...section.root } : null
  subpath.value = section.subpath || ''; openingRevision.value = result.value.revision; draftError.value = ''
}
async function choose() {
  if (!canConfigure.value || disabled.value) return
  const token = session; picking.value = true; draftError.value = ''
  try { const folder = await pickDocumentFolder(); if (token === session && folder) selected.value = folder }
  catch (failure) { if (token === session) draftError.value = failure.message }
  finally { if (token === session) picking.value = false }
}

/** A root binding is shared by the workspace and only changes future record folders. */
async function submit(disconnect = false) {
  if (!canConfigure.value || disabled.value) return
  draftError.value = ''
  const token = session
  try {
    if (!disconnect && !selected.value?.id) throw new Error('Choose an existing folder in Nextcloud first.')
    const body = { revision: openingRevision.value, section: editing.value, folderId: disconnect ? null : selected.value.id, subpath: disconnect ? '' : cleanDocumentSubpath(subpath.value) }
    saving.value = true
    const response = await saveDocumentWorkspaceSettings(body)
    if (token !== session) return
    result.value = response; closeEditor(); emit('changed')
    emit('notify', disconnect ? 'Section disconnected for new records. Existing record folders are kept.' : 'Document folder connected. Record folders will be created on the first upload or saved brief.')
  } catch (failure) {
    if (token === session) draftError.value = failure.message + (failure.status === 409 ? ' Close this editor and refresh to load the latest settings. Your changes have not been saved.' : '')
  } finally { saving.value = false }
}
watch(() => props.workspaceId, () => { closeEditor(); picking.value = false; load() }, { immediate: true })
watch(() => props.canManage, value => { if (!value) closeEditor() })
onBeforeUnmount(() => { controller?.abort(); generation++; session++ })
</script>

<template>
  <details class="settings-disclosure document-folder-settings">
    <summary><span>Shared document folders</span><small>Keep funding, stakeholder and product files in Nextcloud</small></summary>
    <section class="settings-card">
      <header class="document-section-heading"><div><h2>One folder for each section</h2><p class="document-hint">Choose where the team keeps its documents. Each record gets its own folder when you first upload a file or save its information.</p></div><NcButton v-if="native" variant="tertiary" size="small" :disabled="disabled || !!editing" aria-label="Refresh document folder settings" @click="load"><template #icon><Icon name="refresh" :size="18" /></template></NcButton></header>
      <p v-if="!native" class="document-notice">Document folders are available when Relations runs inside Nextcloud. This standalone review does not create or upload files.</p>
      <p v-else-if="loading" class="document-hint" role="status">Checking connected folders…</p>
      <div v-else-if="error" class="message error" role="alert"><p>{{ error }}</p><NcButton variant="secondary" size="small" @click="load">Try again</NcButton></div>
      <template v-else-if="result">
        <p v-if="!canConfigure" class="document-hint">A workspace manager can change these folder connections.</p>
        <div class="document-section-settings-list">
          <article v-for="section in sections" :key="section.key" class="document-section-setting">
            <header><div><h3>{{ section.label }}</h3><p v-if="section.status === 'unavailable'" class="document-hint">Connected folder is unavailable to you.</p><p v-else-if="section.configured" class="document-setting-path">{{ documentPathPreview(section.root, section.subpath, '').replace(/\/$/, '') }}</p><p v-else class="document-hint">No folder connected</p></div><NcButton v-if="canConfigure && editing !== section.key" variant="secondary" size="small" :disabled="disabled || !!editing" @click="edit(section)">{{ section.configured ? 'Change' : 'Connect folder' }}</NcButton></header>
            <a v-if="editing !== section.key && documentUrl(section.root?.url)" :href="documentUrl(section.root.url)" target="_blank" rel="noopener noreferrer" class="document-open-folder">Open in Files <Icon name="arrow" :size="14" /></a>
            <form v-if="editing === section.key" class="document-root-editor" @submit.prevent="submit()">
              <p v-if="draftError" class="message error" role="alert">{{ draftError }}</p>
              <div class="document-root-selection"><span>{{ selected?.path || selected?.name || 'Choose a shared folder the team can access' }}</span><NcButton variant="secondary" :disabled="disabled" @click="choose"><template #icon><Icon name="folder" :size="18" /></template>{{ picking ? 'Choosing…' : selected ? 'Choose another folder' : 'Choose folder' }}</NcButton></div>
              <label class="field field-control"><span>Subfolder path <small>Optional</small></span><input v-model="subpath" :disabled="disabled" maxlength="500" :placeholder="section.key === 'funding' ? 'Document/Funding' : 'Documents'" /><small>Relative to the chosen folder. Missing subfolders are created with the first document.</small></label>
              <p v-if="preview" class="document-path-preview"><span>Future record folder</span><code>{{ preview }}</code></p>
              <p v-if="section.configured" class="document-hint">Changing or disconnecting this root affects new record folders. Existing folders stay where they are and remain connected.</p>
              <div class="document-actions"><NcButton variant="primary" type="submit" :disabled="disabled || !selected">{{ saving ? 'Saving…' : 'Save folder connection' }}</NcButton><NcButton variant="secondary" :disabled="disabled" @click="closeEditor">Cancel</NcButton><NcButton v-if="section.configured" variant="tertiary" :disabled="disabled" @click="submit(true)">Disconnect for new records</NcButton></div>
            </form>
          </article>
        </div>
        <p class="document-permissions-note"><Icon name="shield" :size="16" /><span>{{ result.permissionsNote || 'Files access follows Nextcloud folder sharing. Workspace membership does not automatically grant access to these folders.' }} Choose a team folder or share it with the relevant people in Files.</span></p>
      </template>
    </section>
  </details>
</template>
