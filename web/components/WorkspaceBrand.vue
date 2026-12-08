<script setup>
import { computed, ref, watch } from 'vue'
import { brandingLogoUrl } from '../../shared/branding.js'
const props = defineProps({ branding: Object, workspaceName: String })
const company = computed(() => props.branding?.companyName || '')
const logoUrl = computed(() => brandingLogoUrl(props.branding))
const failed = ref(false)
const initials = computed(() => [...(company.value || props.workspaceName || 'Relations')].slice(0, 2).join('').toUpperCase())
watch(logoUrl, () => { failed.value = false })
</script>
<template>
  <div class="workspace-brand" :title="company ? `${company} · ${workspaceName}` : workspaceName">
    <img v-if="!failed" :src="logoUrl" class="workspace-brand-logo" alt="" width="36" height="36" @error="failed = true" />
    <span v-else class="workspace-brand-logo workspace-brand-fallback" title="Logo unavailable. Review Company appearance in Settings." aria-label="Company logo unavailable">{{ initials }}</span>
    <div><strong>{{ company || workspaceName || 'Relations' }}</strong><small>{{ company ? workspaceName : 'Company workspace' }}</small></div>
  </div>
</template>
<style scoped>
.workspace-brand { display: flex; align-items: center; gap: 10px; padding: 2px 12px; min-width: 0; }
.workspace-brand-logo { flex: 0 0 36px; width: 36px; height: 36px; object-fit: contain; border-radius: 8px; background: var(--color-main-background, #fff); }
.workspace-brand-fallback { display: grid; place-items: center; font-size: 13px; font-weight: 600; color: var(--color-main-text); }
.workspace-brand > div { min-width: 0; }
.workspace-brand strong, .workspace-brand small { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.workspace-brand strong { font-size: 14px; font-weight: 600; color: var(--color-main-text); }
.workspace-brand small { font-size: 12px; color: var(--color-text-maxcontrast); margin-top: 2px; }
</style>
