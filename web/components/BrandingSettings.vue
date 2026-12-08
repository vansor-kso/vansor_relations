<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { api } from '../lib/api.js'
import { DEFAULT_LOGO_SVG, brandingLogoUrl } from '../../shared/branding.js'
import { prepareLogoUpload, saveWorkspaceBranding } from '../lib/branding-upload.js'
const props = defineProps({ branding: Object, canManage: Boolean, workspaceName: String, open: { type: Boolean, default: true } })
const emit = defineEmits(['settings', 'notify'])
const draft = ref({ companyName: '', logo: null }); const saving = ref(false); const reading = ref(false)
const error = ref(''); const note = ref(''); const saved = ref(false); const previewFailed = ref(false); const selectedFile = ref(null)
let generation = 0
let saveController = null
// Comparing saved content preserves local edits across identical bootstrap refreshes.
watch(() => JSON.stringify(props.branding || { companyName: '', logo: null }), value => {
  generation++
  saved.value = saved.value && value === JSON.stringify(draft.value)
  draft.value = JSON.parse(value); error.value = ''; note.value = ''; reading.value = false
}, { immediate: true })
const dirty = computed(() => JSON.stringify(draft.value) !== JSON.stringify(props.branding || { companyName: '', logo: null }))
const previewUrl = computed(() => brandingLogoUrl(draft.value))
const blocked = computed(() => !props.canManage || saving.value || reading.value)
watch(previewUrl, () => { previewFailed.value = false })
onBeforeUnmount(() => { generation++; saveController?.abort() })

/** Preview only a validated local file; saving remains an explicit workspace change. */
async function chooseLogo(event) {
  const file = event.target.files?.[0]
  if (!file) return
  const current = ++generation
  reading.value = true; error.value = ''; note.value = ''; saved.value = false
  try {
    const prepared = await prepareLogoUpload(file)
    if (current !== generation) return
    draft.value = { ...draft.value, logo: prepared.logo }; note.value = prepared.note
  } catch (problem) { if (current === generation) error.value = problem.message || 'The logo could not be opened. Choose another image and try again.' }
  finally { if (current === generation) reading.value = false; event.target.value = '' }
}
/** Restore the neutral mark in the draft; the user saves or discards that change explicitly. */
function removeLogo() {
  draft.value.logo = null; error.value = ''; note.value = ''; saved.value = false
}
/** Discard local edits without modifying the workspace. */
function discard() {
  draft.value = JSON.parse(JSON.stringify(props.branding || { companyName: '', logo: null }))
  error.value = ''; note.value = ''; saved.value = false
}
/** Save only branding so another settings form cannot overwrite scoring or membership changes. */
async function save() {
  if (blocked.value || !dirty.value || previewFailed.value) return
  const current = generation
  saveController = new AbortController()
  saving.value = true; error.value = ''; saved.value = false
  try {
    const result = await saveWorkspaceBranding(draft.value, api, saveController.signal)
    if (current !== generation) return
    draft.value = JSON.parse(JSON.stringify(result.settings.branding)); note.value = ''; saved.value = true
    emit('settings', result.settings); emit('notify', 'Company appearance saved for this workspace.')
  } catch (problem) { if (current === generation && problem.name !== 'AbortError') error.value = problem.message }
  finally { saving.value = false; saveController = null }
}
/** Offer a reusable editable vector example, without using the future company logo. */
function downloadExample() {
  const url = URL.createObjectURL(new Blob([DEFAULT_LOGO_SVG], { type: 'image/svg+xml' }))
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'example-company-logo.svg'; anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>
<template>
  <details class="settings-disclosure company-appearance" :open="open">
    <summary><span>Company appearance</span><small>Company name and logo for this workspace</small></summary>
    <form class="settings-card" @submit.prevent="save">
      <div class="brand-preview"><img v-if="!previewFailed" :src="previewUrl" alt="Company logo preview" width="96" height="96" @error="previewFailed = true" /><div v-else class="preview-unavailable" aria-label="Logo preview unavailable">?</div><div><strong>{{ draft.companyName || workspaceName }}</strong><small>{{ draft.logo ? draft.logo.fileName : 'Example company mark' }}</small><span class="brand-save-state" role="status">{{ reading ? 'Checking image…' : dirty ? 'Preview only · save to apply' : saved ? 'Saved and checked in this workspace' : draft.logo ? 'Current workspace logo' : 'Upload your logo to replace the example mark' }}</span></div></div>
      <p v-if="!canManage" class="muted">A workspace manager can change the company appearance.</p>
      <p v-if="previewFailed" class="error-note" role="alert">The logo could not be displayed. Choose a new image or use the example mark before saving.</p>
      <fieldset class="form-fields" :disabled="blocked">
        <label class="field"><span>Company name</span><input v-model="draft.companyName" maxlength="120" placeholder="Your company" /><small>Leave blank to show the workspace name.</small></label>
        <div class="button-row wrap"><NcButton type="button" variant="secondary" :disabled="blocked" @click="selectedFile?.click()">{{ reading ? 'Checking image…' : draft.logo ? 'Replace logo' : 'Upload company logo' }}</NcButton><NcButton v-if="draft.logo" type="button" variant="tertiary" :disabled="blocked" @click="removeLogo">Use example mark</NcButton></div>
        <input ref="selectedFile" class="sr-only" type="file" accept="image/svg+xml,image/png,image/jpeg,image/webp,.svg,.png,.jpg,.jpeg,.webp" aria-label="Company logo file" :disabled="blocked" @change="chooseLogo" />
        <p class="field-hint">SVG, PNG, JPEG or WebP. Images may be up to 5 MiB and 4096 × 4096 pixels; SVG files may be up to 256 KiB. Images are prepared locally before you save.</p>
        <p class="field-hint">Simple SVG class and inline styles are converted to plain vector artwork. Complex effects or linked artwork should be exported as a PNG.</p>
        <p v-if="note" class="upload-note" role="status">{{ note }}</p>
        <p v-if="error" class="error-note" role="alert">{{ error }}</p>
        <footer v-if="canManage" class="settings-save"><NcButton type="submit" variant="primary" :disabled="blocked || !dirty || previewFailed">{{ saving ? 'Saving and checking…' : 'Save company appearance' }}</NcButton><NcButton v-if="dirty" type="button" variant="tertiary" :disabled="blocked" @click="discard">Discard changes</NcButton></footer>
      </fieldset>
      <button type="button" class="text-button" @click="downloadExample">Download example SVG</button>
    </form>
  </details>
</template>
<style scoped>
.brand-preview { display: flex; align-items: center; gap: 16px; padding: 16px; margin-bottom: 20px; border: 1px solid var(--line); border-radius: 12px; background: var(--canvas); }
.brand-preview img, .preview-unavailable { width: 96px; height: 96px; flex: 0 0 96px; object-fit: contain; border-radius: 12px; background-color: white; background-image: linear-gradient(45deg, #eee 25%, transparent 25%), linear-gradient(-45deg, #eee 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #eee 75%), linear-gradient(-45deg, transparent 75%, #eee 75%); background-size: 16px 16px; background-position: 0 0, 0 8px, 8px -8px, -8px 0; }
.preview-unavailable { display: grid; place-items: center; color: #333; font-size: 24px; }
.brand-preview > div { min-width: 0; }
.brand-preview strong, .brand-preview small { display: block; overflow-wrap: anywhere; }
.brand-preview strong { font-size: 18px; }
.brand-preview small { color: var(--muted); margin-top: 4px; }
.brand-save-state { display: block; margin-top: 8px; font-size: 13px; color: var(--color-text-maxcontrast); }
.upload-note { padding: 10px 12px; border-left: 3px solid var(--color-primary-element); background: var(--color-background-hover); }
.company-appearance .field { max-width: 480px; }
.company-appearance .text-button { margin-top: 12px; }
.company-appearance .settings-save { display: flex; flex-wrap: wrap; gap: 8px; }
@media (max-width: 480px) { .brand-preview { align-items: flex-start; gap: 12px; padding: 12px; } .brand-preview img, .preview-unavailable { width: 72px; height: 72px; flex-basis: 72px; } }
</style>
