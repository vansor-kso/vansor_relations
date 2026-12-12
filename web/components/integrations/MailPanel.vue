<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcDialog from '@nextcloud/vue/components/NcDialog'
import Icon from '../Icon.vue'
import { sortMail } from '../../lib/integrations/mail-matching.js'
import MailRulesForm from './MailRulesForm.vue'
import { recordMail, checkRecordMail, mailUrl, mailAddressLabel, MAIL_STATE_LABELS } from '../../lib/integrations/mail.js'

const props = defineProps({ record: Object, active: Boolean, canEdit: Boolean, busy: Boolean, save: Function })
const emit = defineEmits(['notify', 'changed'])
const result = ref(null); const error = ref(''); const loading = ref(false)
const account = ref(''); const direction = ref('both')
const editing = ref(false); const draft = ref(null); const rulesForm = ref(null); const saving = ref(false); const saveError = ref('')
let controller; let generation = 0; let editGeneration = 0; let timer
const items = computed(() => result.value?.items || [])
const page = ref(1); const pageSize = 5; const messageList = ref(null)
const reading = ref(null); const content = ref(null)
const pages = computed(() => Math.max(1, Math.ceil(items.value.length / pageSize)))
const visibleItems = computed(() => items.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const rules = computed(() => result.value?.effectiveRules || { addresses: [], domains: [] })
const stateMessage = computed(() => MAIL_STATE_LABELS[result.value?.status] || result.value?.reason || '')
const openMail = computed(() => mailUrl(result.value?.openMailUrl))
const formatDate = value => {
  const parsed = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value)
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** Hide all private state immediately when a check fails or the reader closes. */
function clearResults() {
  result.value = null; reading.value = null; content.value = null; page.value = 1
}

/** Keep just one message in memory. Recheck old pages at the normal refresh interval. */
async function checkAccess(message = null, rows = visibleItems.value) {
  if (!props.active || document.hidden || !result.value || loading.value) return
  const token = ++generation
  controller = new AbortController(); loading.value = true
  if (message) { reading.value = message.id; content.value = null }
  try {
    const checked = await checkRecordMail(result.value, message ? [message] : rows, controller.signal, Boolean(message))
    if (token === generation && message) content.value = checked
  } catch (failure) {
    if (token !== generation || failure.name === 'AbortError') return
    clearResults(); error.value = failure.message
  } finally { if (token === generation) loading.value = false }
}

/** Closing the reader also cancels any pending body request. */
function toggleMessage(message) {
  if (reading.value !== message.id) return checkAccess(message)
  controller?.abort(); generation++; loading.value = false
  reading.value = null; content.value = null
}

/** Navigate cached pages in either direction and continue the bounded search only on demand. */
async function movePage(target) {
  if (loading.value) return
  reading.value = null; content.value = null
  if (target > pages.value && result.value?.nextCursor) await load(true)
  else if (result.value) await checkAccess(null, items.value.slice((target - 1) * pageSize, target * pageSize))
  page.value = Math.max(1, Math.min(target, pages.value))
  await nextTick()
  messageList.value?.scrollIntoView({ block: 'start' })
  messageList.value?.focus({ preventScroll: true })
}

/** Abort old searches, discard private rows on failure, and never query hidden panels. */
async function load(more = false) {
  controller?.abort(); const token = ++generation
  if (!props.active || document.hidden) { loading.value = false; clearResults(); return }
  controller = new AbortController(); loading.value = true; error.value = ''
  const previous = more ? result.value : null
  if (!more) clearResults()
  try {
    const response = await recordMail(props.record.id, { cursor: more ? previous?.nextCursor : '', accountId: account.value, direction: direction.value, signal: controller.signal })
    if (token !== generation) return
    if (!response.available || response.status !== 'connected') {
      clearResults(); result.value = { ...response, items: [], nextCursor: null }
      return
    }
    const combined = [...(previous?.items || []), ...(response.items || [])]
    result.value = { ...response, recipientsTruncated: Boolean(previous?.recipientsTruncated || response.recipientsTruncated),
      items: sortMail([...new Map(combined.map(item => [`${item.accountId}:${item.id}`, item])).values()]) }
  } catch (failure) {
    if (token !== generation || failure.name === 'AbortError') return
    clearResults(); error.value = failure.message
  } finally { if (token === generation) loading.value = false }
}
function configure() {
  if (!props.canEdit || props.busy || saving.value || typeof props.save !== 'function') return
  draft.value = JSON.parse(JSON.stringify(props.record)); saveError.value = ''; editing.value = true
}
async function saveRules() {
  if (!props.canEdit || props.busy || saving.value || !editing.value || !draft.value) return
  if (!rulesForm.value?.validate()) return
  const token = editGeneration; const record = JSON.parse(JSON.stringify(draft.value))
  saving.value = true; saveError.value = ''
  try {
    const saved = await props.save(record)
    if (token !== editGeneration) return
    editing.value = false; emit('changed', saved); emit('notify', 'Email tracking rules saved.', 'success')
    await load()
  } catch (failure) { if (token === editGeneration && failure.name !== 'AbortError') saveError.value = failure.message + (failure.status === 409 ? ' Close this dialog and reopen it to use the latest record.' : '') }
  finally { if (token === editGeneration) saving.value = false }
}
function visible() { if (document.hidden) { controller?.abort(); generation++; clearResults(); loading.value = false } else if (props.active) load() }
watch(() => [props.active, props.record.workspaceId, props.record.id, props.record.revision, account.value, direction.value], () => load(), { immediate: true })
/** Changing context closes old drafts; a delayed save must not close a newer record's editor. */
function clearEditor() { editGeneration++; editing.value = false; draft.value = null; saving.value = false; saveError.value = '' }
watch(() => props.record.id, () => { account.value = ''; direction.value = 'both'; clearEditor() })
watch(() => props.canEdit, allowed => { if (!allowed) clearEditor() })
onMounted(() => {
  document.addEventListener('visibilitychange', visible)
  timer = setInterval(() => {
    if (!props.active || document.hidden || loading.value || editing.value) return
    if (reading.value || page.value > 1) checkAccess()
    else load()
  }, 60000)
})
onBeforeUnmount(() => { controller?.abort(); generation++; editGeneration++; clearInterval(timer); document.removeEventListener('visibilitychange', visible) })
</script>

<template>
  <section class="record-mail-panel" aria-label="Related emails">
    <header class="mail-panel-heading"><div><h3>Related emails</h3><p>Messages from your own Nextcloud Mail accounts.</p></div><NcButton variant="tertiary" size="small" :disabled="loading" aria-label="Refresh related emails" @click="load()"><template #icon><Icon name="refresh" :size="18" /></template></NcButton></header>
    <div class="mail-panel-actions"><NcButton v-if="canEdit" variant="secondary" size="small" :disabled="busy" @click="configure">{{ result?.ruleCount ? 'Edit email tracking' : 'Set up email tracking' }}</NcButton><a v-if="openMail" :href="openMail" target="_blank" rel="noopener noreferrer" class="mail-open">Open Mail<Icon name="arrow" :size="14" /></a></div>
    <details v-if="rules.addresses.length || rules.domains.length" class="mail-rule-summary"><summary>{{ rules.addresses.length + rules.domains.length }} matching {{ rules.addresses.length + rules.domains.length === 1 ? 'rule' : 'rules' }}</summary><ul><li v-for="address in rules.addresses" :key="address">{{ address }}</li><li v-for="domain in rules.domains" :key="domain">Any address at {{ domain }}</li></ul></details>
    <div v-if="result?.available" class="mail-panel-filters">
      <label v-if="result.accounts?.length > 1">Account<select v-model="account"><option value="">All my accounts</option><option v-for="item in result.accounts" :key="item.id" :value="String(item.id)">{{ item.email || item.name }}</option></select></label>
      <label>Messages<select v-model="direction"><option value="both">Received & sent</option><option value="received">Received</option><option value="sent">Sent</option></select></label>
    </div>
    <p v-if="loading && !items.length" class="mail-panel-state" role="status">Checking related emails…</p>
    <div v-else-if="error" class="mail-panel-state" role="alert"><p>{{ error }}</p><NcButton variant="secondary" size="small" @click="load()">Try again</NcButton><NcButton v-if="account" variant="tertiary" size="small" @click="account = ''">Use all my accounts</NcButton></div>
    <div v-else-if="stateMessage && result?.status !== 'connected'" class="mail-panel-state"><Icon name="mail" :size="28" /><p>{{ stateMessage }}</p></div>
    <p v-else-if="!items.length && result" class="mail-panel-state">{{ result.queryIncomplete ? 'No exact matches in the folders checked so far. Continue the search below.' : 'No matching emails found. Check the rules or open Mail to synchronize your account.' }}</p>
    <ol v-if="items.length" ref="messageList" tabindex="-1" class="mail-message-list" aria-label="Matching messages">
      <li v-for="message in visibleItems" :key="`${message.accountId}:${message.id}`" class="mail-message" :class="{ unread: message.unread }">
        <div class="mail-message-top"><time :datetime="String(message.sentAt)">{{ message.direction === 'sent' ? 'Sent' : 'Received' }} · {{ formatDate(message.sentAt) }}</time><span v-if="message.hasAttachments" title="Has attachments"><Icon name="document" :size="15" /></span></div>
        <a v-if="mailUrl(message.url)" :href="mailUrl(message.url)" target="_blank" rel="noopener noreferrer" class="mail-message-subject">{{ message.subject || '(No subject)' }}<Icon name="arrow" :size="13" /></a><strong v-else>{{ message.subject || '(No subject)' }}</strong>
        <p class="mail-message-envelope"><span>From</span> {{ mailAddressLabel(message.from) }}</p>
        <p v-if="message.to?.length" class="mail-message-envelope"><span>To</span> {{ mailAddressLabel(message.to) }}</p>
        <p v-if="message.cc?.length" class="mail-message-envelope"><span>Cc</span> {{ mailAddressLabel(message.cc) }}</p>
        <p v-if="message.snippet && !(reading === message.id && content?.text)" class="mail-message-snippet">{{ message.snippet }}</p>
        <div class="mail-reader-actions">
          <NcButton size="small" variant="secondary" :aria-expanded="reading === message.id" :disabled="loading && reading !== message.id" @click="toggleMessage(message)">{{ reading === message.id ? 'Close message' : 'Read here' }}</NcButton>
          <a v-if="mailUrl(message.url)" :href="mailUrl(message.url)" target="_blank" rel="noopener noreferrer" class="mail-open">Open in Mail <Icon name="arrow" :size="14" /></a>
        </div>
        <div v-if="reading === message.id" class="mail-reader" role="region" :aria-label="message.subject || 'Email text'" tabindex="0">
          <p v-if="content?.text" dir="auto">{{ content.text }}</p>
          <p v-else role="status">{{ content?.notice || 'Reading message…' }}</p>
        </div>
      </li>
    </ol>
    <nav v-if="pages > 1 || result?.nextCursor" class="mail-pagination" aria-label="Email pagination">
      <NcButton variant="tertiary" size="small" :disabled="loading || page === 1" @click="movePage(page - 1)">Previous</NcButton>
      <span v-if="items.length" aria-live="polite">{{ (page - 1) * pageSize + 1 }}–{{ Math.min(page * pageSize, items.length) }} of {{ items.length }}{{ result.nextCursor ? '+' : '' }}</span>
      <NcButton variant="secondary" size="small" :disabled="loading || (page === pages && !result?.nextCursor)" @click="movePage(page + 1)">{{ page === pages && result?.queryIncomplete ? 'Continue search' : 'Next' }}</NcButton>
    </nav>
    <p v-if="result?.queryIncomplete" class="mail-panel-footnote" role="status">Showing the matching emails found so far. Continue searching to check the remaining folders and older messages.</p>
    <p v-if="result?.timestampLimitReached" class="mail-panel-footnote" role="status">Mail returned 100 matching candidates with the same timestamp. Some messages at that time may be missing here; open Mail to review the full conversation.</p>
    <p v-if="result?.recipientsTruncated" class="mail-panel-footnote">Some recipient lists are too long to preview here. Open Mail for their full details.</p>
    <p class="mail-panel-footnote">Access is checked every minute while this panel is open. Read here loads text privately from Nextcloud Mail. Messages are never saved in shared records.</p>
  </section>
  <NcDialog v-if="editing" :open="true" name="Email tracking" size="normal" class="vansor-dialog" :no-close="saving || busy" :close-on-click-outside="false" @update:open="!saving && !busy && (editing = false)">
    <div class="vansor-ui"><p class="mail-dialog-context">{{ record.name }}</p><p v-if="saveError" class="message error" role="alert">{{ saveError }}</p><MailRulesForm ref="rulesForm" v-model="draft.data" :disabled="saving || busy" /></div>
    <template #actions><NcButton variant="secondary" :disabled="saving || busy" @click="editing = false">Cancel</NcButton><NcButton variant="primary" :disabled="saving || busy" @click="saveRules">{{ saving ? 'Saving…' : 'Save tracking rules' }}</NcButton></template>
  </NcDialog>
</template>

<style scoped>
.record-mail-panel { display: grid; gap: 14px; min-width: 0; }
.mail-panel-heading { display: flex; gap: 8px; align-items: flex-start; justify-content: space-between; }
.mail-panel-heading h3 { margin: 0 0 4px; font-size: 1rem; }
.mail-panel-heading p, .mail-panel-footnote { color: var(--color-text-maxcontrast); font-size: .8125rem; line-height: 1.5; margin: 0; }
.mail-panel-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.mail-open { display: inline-flex; gap: 4px; align-items: center; font-size: .875rem; }
.mail-rule-summary { font-size: .8125rem; overflow-wrap: anywhere; }
.mail-rule-summary summary { cursor: pointer; font-weight: 600; }
.mail-rule-summary ul { padding-inline-start: 20px; margin: 8px 0 0; }
.mail-panel-filters { display: flex; flex-wrap: wrap; gap: 8px; }
.mail-panel-filters label { flex: 1; min-width: 140px; display: grid; gap: 3px; font-size: .8125rem; }
.mail-panel-filters select { width: 100%; min-width: 0; margin: 0; }
.mail-panel-state { padding: 18px 12px; border: 1px solid var(--color-border); border-radius: var(--border-radius-large); text-align: center; color: var(--color-text-maxcontrast); line-height: 1.5; font-size: .875rem; }
.mail-panel-state p { margin: 8px 0; }
.mail-reader-actions, .mail-pagination { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 10px; }
.mail-pagination { justify-content: space-between; font-size: .875rem; }
.mail-reader { margin-top: 12px; padding: 16px; max-height: 55vh; overflow: auto; background: var(--color-background-hover); border-radius: var(--border-radius-large); }
.mail-reader p { margin: 0; white-space: pre-wrap; line-height: 1.65; overflow-wrap: anywhere; font-size: .9375rem; }
.mail-message-list { scroll-margin-top: 72px; display: grid; gap: 0; list-style: none; margin: 0; padding: 0; }
.mail-message { min-width: 0; padding: 14px 0; border-top: 1px solid var(--color-border); overflow-wrap: anywhere; }
.mail-message-top { display: flex; align-items: center; justify-content: space-between; font-size: .75rem; color: var(--color-text-maxcontrast); margin-bottom: 5px; }
.mail-message-subject { display: inline; font-weight: 600; line-height: 1.5; }
.mail-message-subject svg { margin-inline-start: 4px; }
.mail-message.unread .mail-message-subject::before { content: ''; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--color-primary-element); margin-inline-end: 6px; }
.mail-message-envelope { margin: 4px 0; font-size: .75rem; line-height: 1.4; }
.mail-message-envelope span { color: var(--color-text-maxcontrast); }
.mail-message-snippet { font-size: .8125rem; color: var(--color-text-maxcontrast); line-height: 1.5; margin: 7px 0 0; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.mail-panel-footnote { border-top: 1px solid var(--color-border); padding-top: 12px; }
.mail-dialog-context { margin: 0 0 16px; font-weight: 600; overflow-wrap: anywhere; }
</style>
