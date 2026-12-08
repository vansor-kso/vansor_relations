<script setup>
import { onMounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { api, runtime } from '../../lib/api.js'
import { pickNextcloudFile, uploadNextcloudFile } from '../../lib/integrations.js'
const props = defineProps({ modelValue: Number, disabled: Boolean })
const emit = defineEmits(['update:modelValue', 'selected', 'busy'])
const metadata = ref(null); const error = ref(''); const busy = ref(false); const uploading = ref(false); const uploadInput = ref(null)
async function refresh() {
  if (props.modelValue && Number(metadata.value?.id || metadata.value?.fileId) === props.modelValue) return
  metadata.value = null; error.value = ''
  const fileId = props.modelValue
  if (!fileId) return
  try {
    const result = await api(`/files/${encodeURIComponent(fileId)}`)
    if (props.modelValue === fileId) metadata.value = result.file || result
  } catch {
    if (props.modelValue === fileId) error.value = 'The linked file is unavailable to your account. Choose another file or remove the link.'
  }
}
async function choose() {
  busy.value = true; error.value = ''
  try { const file = await pickNextcloudFile(); if (file) select(file) }
  catch (e) { error.value = e.message || 'The file could not be selected.' }
  finally { busy.value = false }
}
function select(file) { metadata.value = file; emit('update:modelValue', Number(file.id || file.fileId)); emit('selected', file) }
async function upload(event) {
  const file = event.target.files?.[0]; if (!file) return
  busy.value = true; uploading.value = true; error.value = ''
  try { select(await uploadNextcloudFile(file)) }
  catch (e) { error.value = e.message || 'The file could not be uploaded.' }
  finally { busy.value = false; uploading.value = false; event.target.value = '' }
}
watch(busy, value => emit('busy', value));
watch(() => props.modelValue, refresh); onMounted(refresh)
</script>
<template>
  <section class="editor-section file-field">
    <h3>Nextcloud file</h3>
    <template v-if="runtime().mode === 'nextcloud'">
      <p v-if="modelValue" class="selected-file"><Icon name="document" />{{ metadata?.name || 'Linked Nextcloud file' }}<NcButton size="small" variant="tertiary" :disabled="disabled || busy" @click="emit('update:modelValue', null); error = ''">Remove link</NcButton></p>
      <div class="button-row wrap"><NcButton variant="secondary" :disabled="disabled || busy" @click="choose"><template #icon><Icon name="folder" /></template>{{ busy ? (uploading ? 'Uploading file…' : 'Opening Files…') : modelValue ? 'Choose another file' : 'Choose from Files' }}</NcButton><NcButton variant="tertiary" :disabled="disabled || busy" @click="uploadInput.click()"><template #icon><Icon name="upload" /></template>Upload a file</NcButton><input ref="uploadInput" type="file" hidden @change="upload" /></div>
      <p class="field-hint">Files stay in Nextcloud. Linking a file does not change its sharing permissions.</p>
    </template>
    <p v-else class="muted">File selection is available inside Nextcloud. This review can store an external document URL.</p>
    <p v-if="error" class="danger-text" role="alert">{{ error }}</p>
  </section>
</template>
