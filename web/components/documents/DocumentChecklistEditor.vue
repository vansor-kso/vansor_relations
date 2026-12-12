<script setup>
import { computed, nextTick, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import Icon from '../Icon.vue'
import DocumentWorkflowState from './DocumentWorkflowState.vue'
import { normalizeDocumentChecklist } from '../../../shared/document-workspaces.js'
import { documentCategories, fundingDocumentStarter, newDocumentRequirement, recordWithDocumentChecklist } from '../../lib/documents/model.js'
import '../../styles/document-workspaces.css'

const props = defineProps({ record: { type: Object, required: true }, files: { type: Array, default: () => [] }, busy: Boolean, save: { type: Function, required: true } })
const emit = defineEmits(['close', 'saved'])
// Keep the full opening snapshot, including its revision, while the user edits.
const sourceRecord = JSON.parse(JSON.stringify(props.record))
const items = ref(normalizeDocumentChecklist(sourceRecord.data?.documentChecklist || []))
const initial = JSON.stringify(items.value)
const error = ref(''); const saving = ref(false); const confirmDiscard = ref(false); const body = ref(null)
const disabled = computed(() => props.busy || saving.value)

/** New requirements stay unlinked until the user supplies a filename or existing files. */
async function add() {
  if (items.value.length >= 100) return
  items.value.push(newDocumentRequirement())
  await nextTick(); body.value?.querySelectorAll('[data-document-label]').item(items.value.length - 1)?.focus()
}
function close() { if (disabled.value) return; if (JSON.stringify(items.value) !== initial) confirmDiscard.value = true; else emit('close') }
function categoryChanged(item) { item.fileIds = []; item.reviewedFiles = [] }
function toggleFile(item, id, selected) { item.fileIds = selected ? [...new Set([...item.fileIds, id])] : item.fileIds.filter(value => value !== id) }
function availableFiles(item) { return props.files.filter(file => file.category === item.category) }
function missingBindings(item) { return item.fileIds.filter(id => !availableFiles(item).some(file => file.id === id)) }

/** Normalization validates all rows before saving against the captured revision. */
async function submit() {
  if (disabled.value) return
  error.value = ''
  try {
    const updated = recordWithDocumentChecklist(sourceRecord, items.value)
    saving.value = true
    const saved = await props.save(updated)
    window.dispatchEvent(new CustomEvent('vansor-documents-changed', { detail: { recordId: sourceRecord.id } }))
    emit('saved', saved)
  } catch (failure) {
    error.value = failure.message + (failure.status === 409 ? ' Your draft is preserved. Close it and reopen the checklist to load the latest version.' : '')
    await nextTick(); body.value?.querySelector('[role="alert"]')?.focus()
  } finally { saving.value = false }
}
</script>

<template>
  <NcDialog :open="true" name="Document checklist" :no-close="disabled" :close-on-click-outside="false" size="normal" class="vansor-dialog" @update:open="!$event && close()">
    <form class="vansor-ui record-form document-checklist-editor" novalidate @submit.prevent="submit">
      <div ref="body" class="modal-body">
        <p class="document-parent-name">{{ sourceRecord.name }}</p>
        <p class="document-intro">List the documents you need and track preparation progress. Files are detected in the selected folder; reviewing their contents is a separate step.</p>
        <p v-if="error" class="message error" role="alert" tabindex="-1">{{ error }}</p>
        <fieldset :disabled="disabled">
          <div v-if="!items.length" class="document-empty-checklist"><p>Add your requirements, or start with editable funding suggestions.</p><NcButton v-if="sourceRecord.kind === 'funding'" variant="secondary" size="small" @click="items = fundingDocumentStarter()">Use funding starter checklist</NcButton><p v-if="sourceRecord.kind === 'funding'" class="document-hint">Check the actual programme requirements before using these suggestions.</p></div>
          <article v-for="(item, index) in items" :key="item.id" class="document-requirement-editor">
            <header><h4>Document {{ index + 1 }}</h4><NcButton variant="tertiary" size="small" :aria-label="`Remove ${item.label || `document ${index + 1}`}`" @click="items.splice(index, 1)"><template #icon><Icon name="trash" :size="16" /></template>Remove</NcButton></header>
            <label class="field field-control"><span>What is needed? *</span><input v-model="item.label" data-document-label maxlength="180" placeholder="For example, signed partner declaration" required /></label>
            <DocumentWorkflowState v-model="item.workflowState" :label="`Preparation state for ${item.label || `document ${index + 1}`}`" :disabled="disabled" />
            <div class="field-grid">
              <label class="field field-control"><span>Folder</span><select v-model="item.category" @change="categoryChanged(item)"><option v-for="category in documentCategories" :key="category.key" :value="category.key">{{ category.label }}</option></select></label>
              <label class="field field-control"><span>Expected filename</span><input v-model="item.expectedFileName" :disabled="!!item.fileIds.length" maxlength="240" placeholder="partner-declaration.pdf" /><small>{{ item.fileIds.length ? 'The files chosen below are used instead.' : 'Exact filename, including its extension. Letter case does not matter.' }}</small></label>
            </div>
            <label class="document-checkbox"><input v-model="item.required" type="checkbox" />Required for this record</label>
            <details class="document-more-options"><summary>Instructions & existing files <span>Optional</span></summary>
              <label class="field field-control"><span>Instructions</span><textarea v-model="item.notes" rows="2" maxlength="4000" placeholder="What should the reviewer check?" /></label>
              <p class="document-hint">Choose files already in this record's {{ documentCategories.find(category => category.key === item.category)?.label.toLowerCase() }} folder. Every selected file is required for this checklist item.</p>
              <div v-if="availableFiles(item).length" class="document-file-choices"><label v-for="file in availableFiles(item)" :key="file.id" class="document-checkbox"><input type="checkbox" :checked="item.fileIds.includes(file.id)" :disabled="!item.fileIds.includes(file.id) && item.fileIds.length >= 20" @change="toggleFile(item, file.id, $event.target.checked)" /><span>{{ file.name }}</span></label></div>
              <p v-else class="document-hint">No accessible files in this folder yet. Upload them first, or enter the expected filename above.</p>
              <p v-if="missingBindings(item).length" class="document-hint">{{ missingBindings(item).length }} previously linked files are not currently available.</p>
              <NcButton v-if="item.fileIds.length" variant="tertiary" size="small" @click="item.fileIds = []">Clear file links and use filename</NcButton>
            </details>
          </article>
          <NcButton variant="secondary" :disabled="items.length >= 100" @click="add"><template #icon><Icon name="plus" :size="18" /></template>Add required document</NcButton>
          <p class="document-hint">{{ items.length }}/100 items. Done records preparation progress; it does not mark a file reviewed or submit an application.</p>
        </fieldset>
      </div>
      <footer class="modal-footer"><span class="document-hint">Changed requirements need a fresh review.</span><div><NcButton variant="secondary" :disabled="disabled" @click="close">Cancel</NcButton><NcButton variant="primary" type="submit" :disabled="disabled">{{ saving ? 'Saving…' : 'Save checklist' }}</NcButton></div></footer>
    </form>
  </NcDialog>
  <NcDialog v-if="confirmDiscard" :open="true" name="Discard checklist changes?" class="vansor-dialog" @update:open="confirmDiscard = false"><p>Your checklist changes have not been saved.</p><template #actions><NcButton variant="secondary" @click="confirmDiscard = false">Keep editing</NcButton><NcButton variant="error" @click="emit('close')">Discard changes</NcButton></template></NcDialog>
</template>
