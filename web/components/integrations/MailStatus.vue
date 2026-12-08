<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import Icon from '../Icon.vue'
import ConnectionCard from './ConnectionCard.vue'
import { mailStatus, mailUrl, MAIL_STATE_LABELS } from '../../lib/integrations/mail.js'

const result = ref(null); const error = ref(''); const loading = ref(false)
let controller; let active = true
const url = computed(() => mailUrl(result.value?.openMailUrl))
const setupUrl = computed(() => mailUrl(result.value?.setupMailUrl))
const accounts = computed(() => result.value?.status === 'connected' && !error.value ? result.value.accounts || [] : [])
const badge = computed(() => loading.value ? { label: 'Checking…', tone: 'neutral' }
  : error.value ? { label: 'Needs attention', tone: 'warning' }
    : result.value?.status === 'connected' ? { label: 'Connected · accounts checked', tone: 'success' }
      : result.value?.status === 'no-accounts' ? { label: 'No account configured', tone: 'neutral' }
        : result.value ? { label: 'Mail unavailable', tone: 'warning' } : { label: 'Not checked', tone: 'neutral' })

/** Inspect current-user accounts only; account passwords and reconnect forms stay in native Mail. */
async function load() {
  controller?.abort(); const request = new AbortController(); controller = request
  loading.value = true; error.value = ''
  try {
    const current = await mailStatus(request.signal, plan => {
      if (active && controller === request) result.value = plan
    })
    request.signal.throwIfAborted()
    if (!active || controller !== request) return
    result.value = current
  } catch (failure) {
    if (active && controller === request && failure.name !== 'AbortError') error.value = failure.message
  } finally { if (active && controller === request) loading.value = false }
}
onMounted(load)
onBeforeUnmount(() => { active = false; controller?.abort() })
defineExpose({ refresh: load })
</script>
<template>
  <ConnectionCard title="Mail" icon="mail" description="See related emails from your own Nextcloud Mail accounts." :badge="badge">
    <p v-if="error" class="message error" role="alert">{{ error }}</p>
    <p v-else-if="result && result.status !== 'connected'">{{ MAIL_STATE_LABELS[result.status] || result.reason || 'Check Mail access to discover your accounts.' }}</p>
    <ul v-if="accounts.length" class="mail-accounts" aria-label="Your connected Mail accounts">
      <li v-for="account in accounts" :key="account.id"><Icon name="mail" :size="18" /><div><strong>{{ account.email || account.name }}</strong><span v-if="account.name && account.name !== account.email" class="muted">{{ account.name }}</span></div></li>
    </ul>
    <p v-if="accounts.length" class="muted">{{ accounts.length }} {{ accounts.length === 1 ? 'own account is' : 'own accounts are' }} available to Relations. This check reads account access; use Mail to confirm the mailbox can sign in and synchronize.</p>
    <div class="connection-actions">
      <NcButton variant="secondary" :disabled="loading" @click="load"><template #icon><Icon name="refresh" /></template>{{ loading ? 'Checking Mail…' : 'Refresh Mail accounts' }}</NcButton>
      <a v-if="setupUrl" :href="setupUrl" target="_blank" rel="noopener noreferrer" class="native-app-link">Add account in Mail <Icon name="arrow" :size="16" /></a>
      <a v-if="url" :href="url" target="_blank" rel="noopener noreferrer" class="native-app-link">Manage or reconnect in Mail <Icon name="arrow" :size="16" /></a>
    </div>
    <p v-if="url" class="muted">To reconnect, open the account’s menu in Mail, choose its account settings and update the mail-server sign-in there. Return here and refresh after setup. Relations does not ask for or store your email password.</p>
    <p class="muted">In a record’s <strong>Emails</strong> tab, choose matching addresses and exact domains. Existing contact email addresses are included automatically. Each person sees only messages in their own connected Mail accounts; matching rules can be shared with the record.</p>
  </ConnectionCard>
</template>
<style scoped>
.mail-accounts { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: 10px; }
.mail-accounts li { display: flex; align-items: center; gap: 9px; border: 1px solid var(--color-border); border-radius: 8px; padding: 10px 12px; max-width: 100%; }
.mail-accounts li div { display: grid; overflow-wrap: anywhere; }
.mail-accounts li span { font-size: 13px; }
</style>
