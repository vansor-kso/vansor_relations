<script setup>
import { computed, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { api } from '../lib/api.js'
import { MAX_LOGO_BYTES, DEFAULT_LOGO_SVG, brandingLogoUrl, normalizeBranding } from '../../shared/branding.js'
const props = defineProps({ branding: Object, canManage: Boolean, workspaceName: String })
const emit = defineEmits(['settings', 'notify'])
const draft = ref({ companyName: '', logo: null }); const saving = ref(false); const error = ref(''); const selectedFile = ref(null)
// Comparing saved content preserves local edits across identical bootstrap refreshes.
watch(() => JSON.stringify(props.branding || { companyName: '', logo: null }), value => {
  draft.value = JSON.parse(value); error.value = ''
}, { immediate: true })
const dirty = computed(() => JSON.stringify(draft.value) !== JSON.stringify(props.branding || { companyName: '', logo: null }))

/** Preview only a validated local file; saving remains an explicit workspace change. */
async function chooseLogo(event) {
  const file = event.target.files?.[0]
  if (!file) return
  error.value = ''
  try {
    if (file.size > MAX_LOGO_BYTES) throw new Error('Choose a logo of at most 256 KiB.')
    const svg = /\.svg$/i.test(file.name)
    if (!svg && !/\.png$/i.test(file.name)) throw new Error('Choose an SVG or PNG logo.')
    let content
    if (svg) content = await file.text()
    else {
      const bytes = new Uint8Array(await file.arrayBuffer()); let binary = ''
      for (const byte of bytes) binary += String.fromCharCode(byte)
      content = btoa(binary)
    }
    draft.value = normalizeBranding({ ...draft.value, logo: { fileName: file.name, mimeType: svg ? 'image/svg+xml' : 'image/png', content } })
  } catch (problem) { error.value = problem.message }
  event.target.value = ''
}
/** Save only branding so another settings form cannot overwrite scoring or membership changes. */
async function save() {
  saving.value = true; error.value = ''
  try {
    const branding = normalizeBranding(draft.value)
    const result = await api('/settings', { method: 'PUT', body: { branding } })
    draft.value = JSON.parse(JSON.stringify(result.settings?.branding || branding))
    emit('settings', result.settings); emit('notify', 'Company appearance saved for this workspace.')
  } catch (problem) { error.value = problem.message }
  finally { saving.value = false }
}
/** Offer a reusable editable vector example, without using the future company logo. */
function downloadExample() {
  const url = URL.createObjectURL(new Blob([DEFAULT_LOGO_SVG], { type: 'image/svg+xml' }))
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'example-company-logo.svg'; anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>
<template>
  <details class="settings-disclosure company-appearance">
    <summary><span>Company appearance</span><small>Company name and logo for this workspace</small></summary>
    <form class="settings-card" @submit.prevent="save">
      <div class="brand-preview"><img :src="brandingLogoUrl(draft)" alt="Company logo preview" width="64" height="64" /><div><strong>{{ draft.companyName || workspaceName }}</strong><small>{{ draft.logo ? draft.logo.fileName : 'Example company mark · replace when ready' }}</small></div></div>
      <p v-if="!canManage" class="muted">A workspace manager can change the company appearance.</p>
      <fieldset class="form-fields" :disabled="!canManage || saving">
        <label class="field"><span>Company name</span><input v-model="draft.companyName" maxlength="120" placeholder="Your company" /><small>Leave blank to show the workspace name.</small></label>
        <div class="button-row wrap"><NcButton variant="secondary" :disabled="!canManage || saving" @click="selectedFile?.click()">{{ draft.logo ? 'Replace logo' : 'Upload company logo' }}</NcButton><NcButton v-if="draft.logo" variant="tertiary" :disabled="!canManage || saving" @click="draft.logo = null">Use example mark</NcButton></div>
        <input ref="selectedFile" class="sr-only" type="file" accept="image/svg+xml,image/png,.svg,.png" aria-label="Company logo file" :disabled="!canManage || saving" @change="chooseLogo" />
        <p class="field-hint">SVG or PNG, up to 256 KiB. SVG stays sharp at every size. Use a plain SVG with shapes and paths; export styled or linked artwork as PNG.</p>
        <p v-if="error" class="error-note" role="alert">{{ error }}</p>
        <footer v-if="canManage" class="settings-save"><NcButton type="submit" variant="primary" :disabled="saving || !dirty">{{ saving ? 'Saving…' : 'Save company appearance' }}</NcButton></footer>
      </fieldset>
      <button type="button" class="text-button" @click="downloadExample">Download example SVG</button>
    </form>
  </details>
</template>
<style scoped>
.brand-preview { display: flex; align-items: center; gap: 16px; padding: 16px; margin-bottom: 20px; border: 1px solid var(--line); border-radius: 12px; background: var(--canvas); }
.brand-preview img { width: 64px; height: 64px; flex: 0 0 64px; object-fit: contain; border-radius: 12px; background: white; }
.brand-preview > div { min-width: 0; }
.brand-preview strong, .brand-preview small { display: block; overflow-wrap: anywhere; }
.brand-preview strong { font-size: 18px; }
.brand-preview small { color: var(--muted); margin-top: 4px; }
.company-appearance .field { max-width: 480px; }
.company-appearance .text-button { margin-top: 12px; }
</style>
