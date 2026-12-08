<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import { api } from '../../lib/api.js'
import { DEFAULT_FUNDING_REMINDERS, normalizeFundingReminders, resolveFundingReminders } from '../../../shared/funding-reminders.js'

const props = defineProps({ settings: Object, canManage: Boolean })
const emit = defineEmits(['saved', 'notify'])
const current = computed(() => resolveFundingReminders(props.settings))
const snapshot = computed(() => JSON.stringify(current.value))
const draft = ref({ ...current.value })
const busy = ref(false); const error = ref(''); const saved = ref(false)
let controller
const changed = computed(() => JSON.stringify(draft.value) !== snapshot.value)
const invalid = computed(() => {
  try { normalizeFundingReminders(draft.value); return '' }
  catch (failure) { return failure.message }
})
// Replacing bootstrap objects must not discard an unsaved policy edit.
watch(snapshot, value => { draft.value = JSON.parse(value) })
onBeforeUnmount(() => controller?.abort())

/** Save only this complete policy; Calendar writes are verified by the normal coordinator. */
async function save() {
  if (!props.canManage || busy.value || invalid.value) return
  busy.value = true; error.value = ''; saved.value = false; controller = new AbortController()
  try {
    const policy = normalizeFundingReminders(draft.value)
    const result = await api('/settings', { method: 'PUT', body: { fundingReminders: policy }, signal: controller.signal })
    if (controller.signal.aborted) return
    const value = resolveFundingReminders(result.settings?.fundingReminders ?? policy)
    draft.value = { ...value }; emit('saved', value); saved.value = true
    emit('notify', 'Funding reminder settings saved. Connected calendars will be updated by the normal synchronisation.')
  } catch (failure) { if (!controller.signal.aborted) error.value = failure.message }
  finally { if (!controller.signal.aborted) busy.value = false }
}
</script>

<template>
  <details class="funding-reminder-settings">
    <summary><span>Deadline reminders</span><small>{{ current.enabled ? `${current.daysBefore} days before · team setting` : 'Turned off · team setting' }}</small></summary>
    <form class="funding-reminder-content" @submit.prevent="save">
      <p>Get a Calendar display reminder before each connected funding deadline, application date and follow-up. The default is <strong>7 days before</strong>.</p>
      <label class="funding-reminder-toggle"><input v-model="draft.enabled" type="checkbox" :disabled="!canManage || busy" />Remind us before funding deadlines</label>
      <label class="funding-reminder-days"><span>Days before each deadline</span><input v-model.number="draft.daysBefore" type="number" min="1" max="365" step="1" :disabled="!draft.enabled || !canManage || busy" /></label>
      <p class="funding-reminder-help">Connect a calendar in Work → Deck &amp; Calendar first. Keep Relations open for changes to synchronise; your Calendar app delivers the reminder. Confirmed and named dates are included. Completed work and dates without an exact cutoff do not get a new reminder.</p>
      <p class="funding-reminder-help">Changing or turning off this setting updates the app's reminders on connected funding events. Other reminders you added in Calendar are kept. These are display reminders; no emails or invitations are sent.</p>
      <p v-if="!canManage" class="funding-reminder-help">A workspace manager can change this team setting.</p>
      <p v-if="error || invalid" class="danger-text" role="alert">{{ error || invalid }}</p>
      <p v-if="saved && !changed" role="status">Saved. Check Calendar connection status if an update is still pending.</p>
      <div v-if="canManage" class="funding-reminder-actions">
        <NcButton variant="tertiary" :disabled="busy" @click="draft = { ...DEFAULT_FUNDING_REMINDERS }; saved = false">Restore 7-day default</NcButton>
        <NcButton v-if="changed" variant="secondary" :disabled="busy" @click="draft = { ...current }; error = ''; saved = false">Discard changes</NcButton>
        <NcButton variant="primary" type="submit" :disabled="busy || !changed || Boolean(invalid)">{{ busy ? 'Saving…' : 'Save reminders' }}</NcButton>
      </div>
    </form>
  </details>
</template>

<style scoped>
.funding-reminder-settings{border:1px solid var(--color-border,#ddd);border-radius:var(--border-radius-large,12px);margin:0 0 18px}.funding-reminder-settings>summary{cursor:pointer;display:flex;align-items:center;gap:12px;padding:12px 16px;font-weight:600}.funding-reminder-settings>summary:before{content:'▸'}.funding-reminder-settings[open]>summary:before{content:'▾'}.funding-reminder-settings>summary>span{flex:1}.funding-reminder-settings small{font-weight:400;color:var(--color-text-maxcontrast,#666)}.funding-reminder-content{padding:0 16px 16px;max-width:900px}.funding-reminder-content p{line-height:1.55}.funding-reminder-toggle{display:flex;align-items:center;gap:10px;font-weight:600;margin:16px 0}.funding-reminder-toggle input{width:20px!important;height:20px;flex-shrink:0}.funding-reminder-days{display:flex;align-items:center;gap:16px;margin:12px 0}.funding-reminder-days input{max-width:120px}.funding-reminder-help{color:var(--color-text-maxcontrast,#666);font-size:13px}.funding-reminder-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}@media(max-width:600px){.funding-reminder-settings>summary{flex-wrap:wrap}.funding-reminder-settings small{flex-basis:100%}.funding-reminder-days{align-items:flex-start;flex-direction:column;gap:6px}}
</style>
