<script setup>
import { computed } from 'vue'
import { brandingLogoUrl } from '../../shared/branding.js'
const props = defineProps({ branding: Object, workspaceName: String })
const company = computed(() => props.branding?.companyName || '')
</script>
<template>
  <div class="workspace-brand" :title="company ? `${company} · ${workspaceName}` : workspaceName">
    <img :src="brandingLogoUrl(branding)" class="workspace-brand-logo" alt="" width="36" height="36" />
    <div><strong>{{ company || workspaceName || 'Relations' }}</strong><small>{{ company ? workspaceName : 'Company workspace' }}</small></div>
  </div>
</template>
<style scoped>
.workspace-brand { display: flex; align-items: center; gap: 10px; padding: 2px 12px; min-width: 0; }
.workspace-brand-logo { flex: 0 0 36px; width: 36px; height: 36px; object-fit: contain; border-radius: 8px; background: var(--color-main-background, #fff); }
.workspace-brand > div { min-width: 0; }
.workspace-brand strong, .workspace-brand small { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.workspace-brand strong { font-size: 14px; font-weight: 600; color: var(--color-main-text); }
.workspace-brand small { font-size: 12px; color: var(--color-text-maxcontrast); margin-top: 2px; }
</style>
