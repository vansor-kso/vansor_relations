<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import { mailStatus, mailUrl, MAIL_STATE_LABELS } from '../../lib/integrations/mail.js'
const result = ref(null); const error = ref(''); const loading = ref(false)
let controller
const url = computed(() => mailUrl(result.value?.openMailUrl))
async function load() {
  controller?.abort(); controller = new AbortController(); loading.value = true; error.value = ''
  try { result.value = await mailStatus(controller.signal) }
  catch (failure) { if (failure.name !== 'AbortError') { result.value = null; error.value = failure.message } }
  finally { loading.value = false }
}
onMounted(load)
onBeforeUnmount(() => controller?.abort())
</script>
<template>
  <section class="mail-settings">
    <div class="section-line"><h3><Icon name="mail" :size="20" /> Email tracking</h3><NcButton variant="tertiary" size="small" :disabled="loading" @click="load">Refresh Mail</NcButton></div>
    <p v-if="error" role="alert">{{ error }}</p><p v-else-if="loading && !result" role="status">Checking Nextcloud Mail…</p>
    <template v-else-if="result"><p v-if="result.available">{{ result.accounts.length }} {{ result.accounts.length === 1 ? 'email account is' : 'email accounts are' }} available to you.</p><p v-else>{{ MAIL_STATE_LABELS[result.status] || result.reason }}</p></template>
    <p class="muted">Open a record’s <strong>Emails</strong> tab to choose matching addresses and domains. Existing contact email addresses are included automatically. Each person sees only messages in their own connected Mail accounts.</p>
    <a v-if="url" :href="url" target="_blank" rel="noopener noreferrer" class="mail-settings-link">Open Nextcloud Mail <Icon name="arrow" :size="15" /></a>
  </section>
</template>
<style scoped>
.mail-settings { border-top: 1px solid var(--color-border); margin-top: 22px; padding-top: 18px; }
.mail-settings h3 { display: flex; align-items: center; gap: 7px; }
.mail-settings p { margin: 8px 0; line-height: 1.5; }
.mail-settings-link { display: inline-flex; align-items: center; gap: 6px; }
</style>
